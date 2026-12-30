import type { LookId } from '../scene/types.ts'
import { burn } from './burn.ts'
import { cold } from './cold.ts'
import type { LookDef } from './kit.ts'
import { marked } from './marked.ts'
import { meet } from './meet.ts'
import { porch } from './porch.ts'
import { signal } from './signal.ts'
import { thorn } from './thorn.ts'

export const LOOKS: Record<LookId, LookDef> = { marked, meet, burn, thorn, cold, porch, signal }
export const LOOK_LIST: LookDef[] = [marked, meet, burn, thorn, cold, porch, signal]
