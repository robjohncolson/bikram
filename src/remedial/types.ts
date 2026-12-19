export interface FlaggedPose {
  poseId: string;
  poseName: string;
  segmentLabel: string;
  flaggedAt: number;
}

export interface RemedialPrescriptionItem {
  id: string;
  holdSeconds: number;
  reason: string;
}

export interface RemedialPlan {
  id: string;
  createdAt: number;
  flagged: FlaggedPose[];
  summary: string;
  items: RemedialPrescriptionItem[];
  source: 'deepseek' | 'fallback';
}
