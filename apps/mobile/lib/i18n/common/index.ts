import type { Lang } from '../types';
import { de } from './de';
import { en, type CommonMessages } from './en';
import { es } from './es';
import { fr } from './fr';
import { it } from './it';
import { pt } from './pt';

export const common: Record<Lang, CommonMessages> = { en, de, es, it, fr, pt };
