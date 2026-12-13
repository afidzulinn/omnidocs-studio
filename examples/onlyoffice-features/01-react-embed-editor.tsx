/**
 * 01. Embeddable React Document Editor Component (Copy-Paste Ready)
 * Clean-room equivalent inspired by:
 *   - ONLYOFFICE/document-editor-react (Apache-2.0)
 *   - ONLYOFFICE/document-server-integration (Apache-2.0)
 *
 * Works with OmniDocs Studio (/sdk/omnidocs-api.js) or any compatible DocsAPI server.
 */
import React, { useEffect, useRef } from 'react';

export interface EmbedEditorConfig {
  documentId: string;
  mode?: 'edit' | 'view';
  token?: string; // JWT or scoped session token
  width?: string;
  height?: string;
  events?: {
    onDocumentReady?: (payload: { id: string; title: string; type: string }) => void;
    onDocumentSaved?: (payload: { id: string; updatedAt: string }) => void;
    onError?: (err: Error) => void;
  };
}

export interface OmniDocsEditorProps {
  id?: string;
  serverUrl: string; // e.g. "http://localhost:4000"
  config: EmbedEditorConfig;
  className?: string;
}

declare global {
  interface Window {
    OmniDocsAPI?: {
      version: string;
      DocEditor: (
        container: string | HTMLElement,
        config: EmbedEditorConfig & { serverUrl?: string }
      ) => { iframe: HTMLIFrameElement; destroy: () => void };
    };
  }
}

const loadedScripts = new Map<string, Promise<void>>();

function loadSdkScript(src: string): Promise<void> {
  if (loadedScripts.has(src)) return loadedScripts.get(src)!;
  const promise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existing && window.OmniDocsAPI) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load OmniDocs SDK from ${src}`));
    document.head.appendChild(script);
  });
  loadedScripts.set(src, promise);
  return promise;
}

export const OmniDocsEditor: React.FC<OmniDocsEditorProps> = ({
  id = 'omnidocs-editor-mount',
  serverUrl,
  config,
  className,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let instance: { destroy: () => void } | null = null;
    let cancelled = false;
    const base = serverUrl.replace(/\/$/, '');

    loadSdkScript(`${base}/sdk/omnidocs-api.js`)
      .then(() => {
        if (cancelled || !hostRef.current || !window.OmniDocsAPI) return;
        instance = window.OmniDocsAPI.DocEditor(hostRef.current, {
          ...config,
          serverUrl: base,
        });
      })
      .catch((err) => {
        config.events?.onError?.(err as Error);
      });

    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, [serverUrl, config.documentId, config.mode, config.token, config.width, config.height]);

  return <div id={id} ref={hostRef} className={className} />;
};
