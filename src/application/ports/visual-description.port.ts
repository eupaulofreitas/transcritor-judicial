import { VisualEvent } from '@/domain/entities/transcription-job';

export interface DescribeVideoParams {
  localFilePath: string;
  mimeType: string;
}

export interface VisualDescriptionPort {
  describeVideo(params: DescribeVideoParams): Promise<VisualEvent[]>;
}
