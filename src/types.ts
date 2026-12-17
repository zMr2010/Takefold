export type Take = { id: string; start: number; end: number; text: string }
export type Group = { takes: Take[]; selected: number; muted: boolean }
export type Segment = { start: number; end: number }
