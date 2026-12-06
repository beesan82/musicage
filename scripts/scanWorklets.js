// Static scan of the worklets under src/ (build 21 crash, 2026-12-06).
//
// On the device a worklet runs on the UI runtime. A plain JS function it
// captures is not copied there: calling it throws ("Tried to synchronously
// call a non-worklet function ... on the UI thread"), and an exception in a
// frame callback or a mapper aborts the app. Under Jest every worklet is a
// plain function, so such a call passes all the tests.
//
// The worklets Babel plugin also turns each module-level worklet into a value
// that captures the worklets it calls when it is defined: a worklet declared
// before a worklet it calls captures `undefined` (motion.ts `cappedStagger`).
//
// And the plugin unpacks those captured values at the top of the worklet's
// body (`const { … } = this.__closure`). A parameter default is evaluated
// before the body, so on the UI runtime it cannot see them: a default that
// names a module constant (`holdMs = METER_PEAK_HOLD_MS`) throws a
// ReferenceError whenever the argument is left out. This is what aborted
// build 21 (bandMeter.ts meterPeaksFrame, on the first `bars-bold` frame).
//
// This reports, for every worklet body (module-level 'worklet' functions,
// nested ones, and the callbacks given to the Reanimated hooks):
//   DEFAULT-CAPTURE  a parameter default that names anything but a literal,
//                    a global or an earlier parameter
//   NON-WORKLET  a call to a function of this repo that has no 'worklet'
//   ORDER        a module-level worklet calling a same-module worklet declared after it
//   VALUE-CALL   a call through a module-level non-function value
//   UNKNOWN      a call to a name it cannot resolve (a prop, a closure variable)
//   EXTERNAL     a call to an imported package function
//   METHOD       a method call (obj.fn()) on something other than Math/Number/...
//
// Usage: node scripts/scanWorklets.js   (prints the findings)
//        require('./scanWorklets').scan(root) -> string[]

const fs = require('fs');
const path = require('path');

const HOOKS = new Set([
  'useDerivedValue',
  'useFrameCallback',
  'useAnimatedReaction',
  'useAnimatedStyle',
  'useAnimatedProps',
]);
const GLOBAL_OK = new Set([
  'undefined',
  'NaN',
  'Infinity',
  'Math',
  'Number',
  'String',
  'Array',
  'Object',
  'Boolean',
  'isFinite',
  'isNaN',
  'parseInt',
  'parseFloat',
  'JSON',
]);

function scan(root = path.resolve(__dirname, '..')) {
  const ts = require(path.join(root, 'node_modules/typescript'));
  const srcDir = path.join(root, 'src');
  const files = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name !== '__tests__') walk(p);
      } else if (/\.(ts|tsx)$/.test(e.name) && !e.name.endsWith('.d.ts')) files.push(p);
    }
  })(srcDir);

  const hasWorkletDirective = (fn) => {
    const body = fn.body;
    if (!body || !ts.isBlock(body)) return false;
    const first = body.statements[0];
    return (
      !!first &&
      ts.isExpressionStatement(first) &&
      ts.isStringLiteral(first.expression) &&
      first.expression.text === 'worklet'
    );
  };

  const resolveImport = (from, spec) => {
    if (!spec.startsWith('.')) return null;
    const base = path.resolve(path.dirname(from), spec);
    for (const c of [base + '.ts', base + '.tsx', base + '/index.ts', base + '/index.tsx']) {
      if (fs.existsSync(c)) return c;
    }
    return null;
  };

  const modules = new Map();
  for (const f of files) {
    const sf = ts.createSourceFile(
      f,
      fs.readFileSync(f, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const decls = new Map();
    const imports = new Map();
    for (const st of sf.statements) {
      if (ts.isFunctionDeclaration(st) && st.name) {
        decls.set(st.name.text, { pos: st.pos, worklet: hasWorkletDirective(st), node: st });
      }
      if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations) {
          if (!ts.isIdentifier(d.name)) continue;
          const init = d.initializer;
          if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
            decls.set(d.name.text, { pos: st.pos, worklet: hasWorkletDirective(init), node: init });
          } else {
            decls.set(d.name.text, { pos: st.pos, worklet: null });
          }
        }
      }
      if (ts.isImportDeclaration(st) && st.importClause && !st.importClause.isTypeOnly) {
        const target = resolveImport(f, st.moduleSpecifier.text);
        const nb = st.importClause.namedBindings;
        if (nb && ts.isNamedImports(nb)) {
          for (const el of nb.elements) {
            if (el.isTypeOnly) continue;
            imports.set(el.name.text, {
              file: target,
              name: (el.propertyName || el.name).text,
              ext: st.moduleSpecifier.text,
            });
          }
        }
      }
    }
    modules.set(f, { sf, decls, imports });
  }

  const lookup = (file, name, seen = new Set()) => {
    const m = modules.get(file);
    if (!m) return { kind: 'external' };
    if (m.decls.has(name)) return { kind: 'local', file, ...m.decls.get(name) };
    if (m.imports.has(name)) {
      const imp = m.imports.get(name);
      if (!imp.file) return { kind: 'external', ext: imp.ext };
      const key = imp.file + ':' + imp.name;
      if (seen.has(key)) return { kind: 'unknown' };
      seen.add(key);
      return { ...lookup(imp.file, imp.name, seen), viaImport: true };
    }
    return { kind: 'unknown' };
  };

  const rel = (p) => path.relative(root, p).split(path.sep).join('/');
  const out = [];

  const scanWorklet = (file, fnNode, label, moduleLevelPos) => {
    const sf = modules.get(file).sf;
    // Parameter defaults: only literals, globals and earlier parameters.
    const earlier = new Set();
    for (const param of fnNode.parameters || []) {
      if (param.initializer) {
        (function visitDefault(n) {
          if (ts.isIdentifier(n)) {
            const parent = n.parent;
            const isPropertyName =
              (ts.isPropertyAccessExpression(parent) && parent.name === n) ||
              (ts.isPropertyAssignment(parent) && parent.name === n);
            if (!isPropertyName && !earlier.has(n.text) && !GLOBAL_OK.has(n.text)) {
              const line = sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
              out.push(`DEFAULT-CAPTURE  ${rel(file)}:${line}  ${label}: a parameter default names ${n.text}`);
            }
          }
          ts.forEachChild(n, visitDefault);
        })(param.initializer);
      }
      if (ts.isIdentifier(param.name)) earlier.add(param.name.text);
    }
    const localNames = new Set();
    (function collect(n) {
      if (
        (ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isFunctionDeclaration(n)) &&
        n.name &&
        ts.isIdentifier(n.name)
      ) {
        localNames.add(n.name.text);
      }
      if (ts.isBindingElement(n) && ts.isIdentifier(n.name)) localNames.add(n.name.text);
      ts.forEachChild(n, collect);
    })(fnNode);
    (function visit(n) {
      if (ts.isCallExpression(n)) {
        const callee = n.expression;
        const line = sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
        const at = `${rel(file)}:${line}`;
        if (ts.isIdentifier(callee)) {
          const name = callee.text;
          if (!localNames.has(name) && !GLOBAL_OK.has(name)) {
            const r = lookup(file, name);
            if (r.kind === 'local') {
              if (r.worklet === false) out.push(`NON-WORKLET  ${at}  ${label} calls ${name} (${rel(r.file)})`);
              if (r.worklet === null) out.push(`VALUE-CALL   ${at}  ${label} calls ${name}`);
              if (moduleLevelPos != null && !r.viaImport && r.file === file && r.pos > moduleLevelPos) {
                out.push(`ORDER        ${at}  ${label} calls ${name}, declared later`);
              }
            } else if (r.kind === 'external') {
              out.push(`EXTERNAL     ${at}  ${label} calls ${name} (${r.ext || '?'})`);
            } else {
              out.push(`UNKNOWN      ${at}  ${label} calls ${name}`);
            }
          }
        } else if (ts.isPropertyAccessExpression(callee)) {
          const head = callee.expression.getText(sf).split(/[.([]/)[0];
          if (!GLOBAL_OK.has(head)) out.push(`METHOD       ${at}  ${label} calls ${callee.getText(sf)}`);
        }
      }
      ts.forEachChild(n, visit);
    })(fnNode.body || fnNode);
  };

  const isHookCallback = (n) =>
    ts.isCallExpression(n.parent) &&
    ts.isIdentifier(n.parent.expression) &&
    HOOKS.has(n.parent.expression.text) &&
    n.parent.arguments[0] === n;

  for (const [f, m] of modules) {
    for (const [name, d] of m.decls) if (d.worklet) scanWorklet(f, d.node, name, d.pos);
    (function visit(n) {
      if ((ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && (isHookCallback(n) || hasWorkletDirective(n))) {
        const topLevel =
          ts.isVariableDeclaration(n.parent) &&
          n.parent.parent.parent &&
          n.parent.parent.parent.parent === m.sf;
        if (!topLevel) {
          const line = m.sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
          const label = isHookCallback(n) ? `${n.parent.expression.text}@${line}` : `inline@${line}`;
          scanWorklet(f, n, label, null);
        }
      }
      ts.forEachChild(n, visit);
    })(m.sf);
  }
  return [...new Set(out)].sort();
}

module.exports = { scan };

if (require.main === module) {
  console.log(scan().join('\n'));
}
