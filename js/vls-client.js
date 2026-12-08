// VLS · Supabase 연결 하나를 사이트 전체가 함께 씁니다 (로그인 상태 공유).
// js/supabase-config.js 가 먼저 로드되어 있어야 합니다.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const cfg = window.VLS_SUPABASE || {};
export const configured = !!(cfg.url && cfg.publishableKey);
export const sb = configured
  ? createClient(cfg.url, cfg.publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'vls-auth' },
    })
  : null;
