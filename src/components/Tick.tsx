import { StyleSheet, View } from 'react-native';

/** The mark of the current choice, drawn from two sides of a box: it needs no glyph from the font. */
export function Tick({ color, testID }: { color: string; testID?: string }) {
  return <View style={[styles.tick, { borderColor: color }]} testID={testID} />;
}

const styles = StyleSheet.create({
  tick: {
    borderBottomWidth: 2,
    borderRightWidth: 2,
    height: 11,
    marginBottom: 3,
    transform: [{ rotate: '45deg' }],
    width: 6,
  },
});
