// Pronunciation with the iPhone's Japanese voice (Web Speech API). The
// reading in kana is spoken, not the kanji: the voice could pick another
// reading of a homograph.
let voice: SpeechSynthesisVoice | null = null

function japaneseVoice() {
  if (voice) return voice
  const all = speechSynthesis.getVoices().filter((v) => /^ja[-_]/i.test(v.lang))
  // Prefer an enhanced or premium voice when the user installed one.
  voice = all.find((v) => /premium|enhanced|améliorée/i.test(v.name)) ?? all.find((v) => v.localService) ?? all[0] ?? null
  return voice
}

export const canSpeak = () => typeof speechSynthesis !== 'undefined'

export function speak(text: string) {
  if (!canSpeak() || !text) return
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'ja-JP'
  const v = japaneseVoice()
  if (v) u.voice = v
  u.rate = 0.85
  speechSynthesis.speak(u)
}
