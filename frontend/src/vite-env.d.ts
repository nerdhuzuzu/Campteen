/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_V2_API_URL?: string;
  readonly VITE_V2_WS_URL?: string;
  readonly VITE_PUBLIC_APP_URL?: string;
  readonly VITE_RAZORPAY_KEY_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
