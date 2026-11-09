import type { Lang } from '../types';
import { de } from './de';
import { en, type ReelMessages } from './en';
import { es } from './es';
import { fr } from './fr';
import { it } from './it';
import { pt } from './pt';

export const reel: Record<Lang, ReelMessages> = { en, de, es, it, fr, pt };
