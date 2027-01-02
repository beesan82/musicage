/** A setup guide of the settings sheet: what to do, in order. */
export interface Guide {
  title: string;
  steps: readonly string[];
  note?: string;
}

// Where the tokens come from was checked against the decisions-bridge README and
// the gaze-robot SPIKE-GADGET.md on 2027-01-02. Change these steps from those,
// not from memory. Never put a token, or a part of one, in a step.

export const BRIDGE_TOKEN_GUIDE: Guide = {
  title: 'ブリッジトークンの出し方',
  steps: [
    'ブリッジトークンは、相棒（Muse）のVMで管理している合言葉です。Webサイトでは発行しません。',
    '相棒に「ブリッジトークンを教えて」と頼みます。自分で調べるときは、VMの「~/workspace/projects/decisions-bridge/tokens.json」を開き、BRIDGE_TOKENの値を探します。',
    'その値をコピーして、上の「ブリッジトークン」の欄に貼り付けます。前後に空白や改行が入っても、自動で取り除きます。',
    '「保存」を押します。「トークンは保存済みです。」と出れば完了です。',
    '「Decisions（背景の選択）」をオンにします。',
    'トークンを作り直すときは、VMの「decisions-bridge」フォルダで「python3 rotate_token.py」を実行します。古いトークンは使えなくなるので、新しい値を貼り付けて保存し直してください。反映まで十数秒かかることがあります。',
  ],
  note: 'トークンは、チャットやGitに貼らないでください。入力欄では伏せ字になり、保存したあとは画面で見ることができません。曲の再生中に「トークンが違います」と出たら、今のトークンを貼り付けて保存し直してください。',
};

export const SDK_TOKEN_GUIDE: Guide = {
  title: 'SDKトークンの出し方',
  steps: [
    'ブラウザで「gadgets.muse.ai」を開き、SDKトークンを発行します。',
    '発行したトークンをコピーして、上の「SDKトークン」の欄に貼り付けます。前後に空白や改行が入っても、自動で取り除きます。',
    '「保存」を押します。「SDKトークンは保存済みです。」と出れば保存できています。',
    'Museアプリでcommunity devicesを有効にしてから、下の「ペアリングの手順」に進みます。',
  ],
  note: 'トークンは、チャットやGitに貼らないでください。このiPhoneのキーチェーンに保存され、保存したあとは画面で見ることができません。',
};

export const PAIRING_GUIDE: Guide = {
  title: 'ペアリングの手順',
  steps: [
    'Museアプリの入ったiPhoneをもう1台用意し、2台ともBluetoothをオンにします。MUSICAGEと同じiPhoneのMuseアプリではペアリングできません。',
    'このiPhoneで「Muse接続（演出案）」をオンにし、SDKトークンを保存します。',
    '下の「ペアリングを始める」を押します。Bluetoothの使用を聞かれたら許可してください。',
    'このiPhoneに「MuseGadget-」で始まる名前が出ます。',
    'もう1台のiPhoneのMuseアプリでAdd Deviceを開き、一覧から同じ名前を選びます。',
    'このiPhoneに「Museとペアリングしますか？」と出たら、「ペアリングする」を押します。自分で選んだ覚えがないときは「やめる」を押してください。',
    '「ペアリング済みです」と出れば完了です。アプリを再起動しても、ペアリングし直す必要はありません。',
  ],
  note: '終わるまで、このアプリを開いたままにしてください。別のアプリに切り替えると、ペアリングは中断します。',
};
