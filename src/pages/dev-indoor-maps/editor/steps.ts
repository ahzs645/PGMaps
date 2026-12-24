/** The parts of the campus editor. The page knows them before the editor itself is loaded. */
export const editorSteps = ['paths', 'doors', 'offices', 'places', 'access', 'plan', 'logos', 'walk'] as const
export type EditorStep = (typeof editorSteps)[number]
