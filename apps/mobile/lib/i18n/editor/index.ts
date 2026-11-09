import type { Lang } from '../types';
import { de } from './de';
import { en, type EditorMessages } from './en';
import { es } from './es';
import { fr } from './fr';
import { it } from './it';
import { pt } from './pt';

export const editor: Record<Lang, EditorMessages> = { en, de, es, it, fr, pt };
