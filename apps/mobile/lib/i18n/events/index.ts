import type { Lang } from '../types';
import { de } from './de';
import { en, type EventsMessages } from './en';
import { es } from './es';
import { fr } from './fr';
import { it } from './it';
import { pt } from './pt';

export const events: Record<Lang, EventsMessages> = { en, de, es, it, fr, pt };
