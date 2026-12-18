export interface PanitasRuntimeConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
}
declare global {
  interface Window {
    PANITAS_CONFIG?: PanitasRuntimeConfig;
  }
}
const runtime = typeof window === 'undefined' ? undefined : window.PANITAS_CONFIG;
export const environment = {
  production: false,
  supabaseUrl: runtime?.supabaseUrl ?? '',
  supabaseAnonKey: runtime?.supabaseAnonKey ?? '',
};
