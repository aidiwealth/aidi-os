// Shared helpers for downloading the pipeline and pitches.
import { mdPlain } from '../../shared/markdown'
export const ROUND_LABEL: Record<string, string> = { pre_seed: 'Pre-seed', seed: 'Seed', series_a: 'Series A', series_b: 'Series B', later: 'Later' }
export const REC_LABEL: Record<string, string> = { prioritise: 'Prioritise', review: 'Review', likely_pass: 'Likely pass' }
export const STAGE_LABEL: Record<string, string> = { screening: 'Screening', first_call: 'First call', diligence: 'Diligence', ic: 'IC', invested: 'Invested', passed: 'Passed' }
export const PITCH_STATUS: Record<string, string> = { new: 'New', screened: 'Screened', advancing: 'Advancing', on_hold: 'On hold', declined: 'Declined' }
// Long text as plain text, trimmed to what a spreadsheet cell holds comfortably.
export const plain = (s: string | null | undefined, n = 4000) => (s ? mdPlain(s).slice(0, n) : '')
export const num = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? '' : Number(v))
export const day = (v: string | Date | null | undefined) => (v ? new Date(v).toISOString().slice(0, 10) : '')
export const stamp = () => new Date().toISOString().slice(0, 10)
