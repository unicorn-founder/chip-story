import type { Lang } from '../types';
import { de } from './de';
import { en, type ReplayMessages } from './en';
import { es } from './es';
import { fr } from './fr';
import { it } from './it';
import { pt } from './pt';

export const replay: Record<Lang, ReplayMessages> = { en, de, es, it, fr, pt };
