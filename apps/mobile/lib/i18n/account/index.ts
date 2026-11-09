import type { Lang } from '../types';
import { de } from './de';
import { en, type AccountMessages } from './en';
import { es } from './es';
import { fr } from './fr';
import { it } from './it';
import { pt } from './pt';

export const account: Record<Lang, AccountMessages> = { en, de, es, it, fr, pt };
