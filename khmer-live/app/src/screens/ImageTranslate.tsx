import { CameraTranslate } from './CameraTranslate';
import type { ToolProps } from '../tools/ui';

/**
 * Image / screenshot translation: the camera tool's pipeline starting from a file — `initialFile`
 * (e.g. a screenshot shared into the Android app) or the import button. Multilingual images are
 * read in reading order (the order is asked for in the server's prompt).
 */
export function ImageTranslate(props: ToolProps) {
  return <CameraTranslate {...props} mode="image" />;
}
