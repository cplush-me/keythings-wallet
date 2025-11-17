declare namespace chrome.offscreen {
  type Reason =
    | 'AUDIO_PLAYBACK'
    | 'AUDIO_CAPTURE'
    | 'VIDEO_CAPTURE'
    | 'DOM_PERSISTENCE'
    | 'DOM_SCRAPING'
    | 'LOCAL_STORAGE';

  interface CreateParameters {
    url: string;
    reasons: Reason[];
    justification: string;
  }

  function createDocument(details: CreateParameters): Promise<void>;
  function hasDocument(): Promise<boolean>;
  function closeDocument(): Promise<void>;
}
