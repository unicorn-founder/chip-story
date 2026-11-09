import type { Lang } from '../types';
import { de } from './de';
import { en, type ChipsMessages } from './en';
import { es } from './es';
import { fr } from './fr';
import { it } from './it';
import { pt } from './pt';

export const chips: Record<Lang, ChipsMessages> = { en, de, es, it, fr, pt };
