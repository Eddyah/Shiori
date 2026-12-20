// KANJIDIC2 kun'yomi: 「ちい.さい」 = stem ちい + okurigana さい; 「こ-」 prefix.
export function splitKun(k: string): { stem: string; oku: string } {
  const [stem, oku = ''] = k.replace(/-/g, '…').split('.')
  return { stem, oku }
}
