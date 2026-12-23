export type Tab = 'scan' | 'words' | 'quiz' | 'history'

/** A quiz with questions left to answer: no reload for a new version meanwhile. */
export const quizSession = { running: false }
