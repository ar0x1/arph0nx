/**
 * AI Music Classification Foundation
 *
 * Prepared for a future server-side Gemini classification endpoint (/api/classify).
 * Core invariants:
 * 1. Never classifies solely from title keywords.
 * 2. AI classification NEVER grants copyright or playback rights.
 * 3. Non-music content (gaming, vlogs, tutorials, news, podcasts) is rejected.
 * 4. Legitimate non-Phonk music remains fully eligible.
 * 5. Low-confidence items route to /moderationQueue for human review.
 */

import { ContentType, ModerationStatus } from '../types/models';

export interface ClassificationInput {
  title: string;
  description?: string;
  channelName?: string;
  sourceProvider: string;
  durationSec?: number;
  existingTags?: string[];
  audioFeaturesSummary?: string;
  transcriptExcerpt?: string;
}

export interface ClassificationResult {
  isMusicRelated: boolean;
  rejectionReason?:
    | 'gaming'
    | 'vlog'
    | 'tutorial'
    | 'news'
    | 'podcast'
    | 'non_music_other';
  contentType: ContentType | null;
  primaryGenre: string | null;
  subgenres: string[];
  language: string;
  tags: string[];
  confidence: number;
  recommendedStatus: ModerationStatus;
  classifierVersion: string;
}

export interface MusicClassifierService {
  readonly mode: 'unconfigured_gemini_proxy' | 'gemini_server';
  classify(input: ClassificationInput): Promise<ClassificationResult>;
}

export const CLASSIFICATION_THRESHOLDS = {
  AUTO_APPROVE_MIN: 0.88,
  MODERATION_QUEUE_MIN: 0.45,
} as const;

export function routeClassificationToModerationStatus(params: {
  isMusicRelated: boolean;
  confidence: number;
}): ModerationStatus {
  if (!params.isMusicRelated) {
    return ModerationStatus.REJECTED;
  }
  if (params.confidence >= CLASSIFICATION_THRESHOLDS.AUTO_APPROVE_MIN) {
    return ModerationStatus.APPROVED;
  }
  if (params.confidence >= CLASSIFICATION_THRESHOLDS.MODERATION_QUEUE_MIN) {
    return ModerationStatus.PENDING;
  }
  return ModerationStatus.FLAGGED;
}

/**
 * Placeholder client interface for the future server-side Gemini classifier.
 * Deliberately refuses to fake AI classification or invent API keys.
 */
export const unconfiguredGeminiClassifier: MusicClassifierService = {
  mode: 'unconfigured_gemini_proxy',
  async classify(_input: ClassificationInput): Promise<ClassificationResult> {
    throw new Error(
      'AI classification endpoint (/api/classify) is not yet connected. Configure a server-side Gemini route before running automated classification.'
    );
  },
};
