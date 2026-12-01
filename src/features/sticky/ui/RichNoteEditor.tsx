// TAIO Time App — Rich Note Editor for Free Sticky Notes (PRD v0.3.57 Part G & v0.3.61 Part D)
'use client';

import React, { useRef, useEffect, useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { List } from 'lucide-react';
import { STICKY_COLORS, StickyColor } from '../model/stickyTypes';

interface RichNoteEditorProps {
  color: StickyColor;
  initialContent: string;
  initialHtml?: string;
  placeholder?: string;
  onChange: (plainText: string, html: string) => void;
  onBlur?: () => void;
  autoFocus?: boolean;
}

/**
 * Whitelist sanitizer: retains only plain text and <b>, <i>, <u>, <s>, <br>, <div>.
 * Strips all attributes, scripts, images, links, tables, styles, classes.
 */
export function sanitizeStickyHtml(rawHtml: string): string {
  if (typeof window === 'undefined') return rawHtml;
  if (!rawHtml) return '';

  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');

  function cleanNode(node: Node): Node | null {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.textContent || '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return null;
    }

    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();

    // Dangerous tags to drop completely with children
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'EMBED'].includes(tag)) {
      return null;
    }

    // Line breaks
    if (tag === 'BR') {
      return document.createElement('br');
    }

    // Formatting tags to preserve
    let cleanEl: HTMLElement | null = null;
    if (tag === 'B' || tag === 'STRONG') {
      cleanEl = document.createElement('b');
    } else if (tag === 'I' || tag === 'EM') {
      cleanEl = document.createElement('i');
    } else if (tag === 'U') {
      cleanEl = document.createElement('u');
    } else if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') {
      cleanEl = document.createElement('s');
    } else if (tag === 'UL') {
      cleanEl = document.createElement('ul');
    } else if (tag === 'LI') {
      cleanEl = document.createElement('li');
    } else if (tag === 'DIV' || tag === 'P') {
      cleanEl = document.createElement('div');
    }

    if (cleanEl) {
      // Append sanitized children without attributes
      for (let i = 0; i < el.childNodes.length; i++) {
        const child = cleanNode(el.childNodes[i]);
        if (child) cleanEl.appendChild(child);
      }
      return cleanEl;
    }

    // For any other tags (e.g. span, a, h1, etc.), strip the wrapper but keep clean children
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < el.childNodes.length; i++) {
      const child = cleanNode(el.childNodes[i]);
      if (child) fragment.appendChild(child);
    }
    return fragment;
  }

  const container = document.createElement('div');
  for (let i = 0; i < doc.body.childNodes.length; i++) {
    const child = cleanNode(doc.body.childNodes[i]);
    if (child) container.appendChild(child);
  }

  return container.innerHTML;
}

export const RichNoteEditor: React.FC<RichNoteEditorProps> = ({
  color,
  initialContent,
  initialHtml,
  placeholder = "Ghi ý nghĩ, công việc, danh sách… (gõ giờ '15:30 làm việc' để tự xếp lịch)",
  onChange,
  onBlur,
  autoFocus = false,
}) => {
  const c = STICKY_COLORS[color];
  const editorRef = useRef<HTMLDivElement>(null);
  const [isFocused, setIsFocused] = useState(false);
  const isComposingRef = useRef(false);
  const [keyboardMetrics, setKeyboardMetrics] = useState<{ open: boolean; topPx: number }>({ open: false, topPx: 0 });
  const [activeFormats, setActiveFormats] = useState({
    bold: false,
    italic: false,
    underline: false,
    strikeThrough: false,
    unorderedList: false,
  });

  const syncFormatStates = useCallback(() => {
    try {
      setActiveFormats({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strikeThrough: document.queryCommandState('strikeThrough'),
        unorderedList: document.queryCommandState('insertUnorderedList'),
      });
    } catch {}
  }, []);

  // PRD v0.3.61 Part D1-D2: Track virtual keyboard via visualViewport so toolbar stays pinned right above keyboard
  useEffect(() => {
    if (typeof window === 'undefined' || !isFocused) {
      setKeyboardMetrics({ open: false, topPx: 0 });
      return;
    }
    const updateViewport = () => {
      const vv = window.visualViewport;
      if (!vv) {
        setKeyboardMetrics({ open: false, topPx: 0 });
        return;
      }
      const kbInset = Math.max(0, window.innerHeight - (vv.height + vv.offsetTop));
      const isKbOpen = kbInset > 80;
      const topPx = Math.max(8, Math.round(vv.offsetTop + vv.height - 46));
      setKeyboardMetrics({ open: isKbOpen, topPx });
    };
    updateViewport();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', updateViewport);
    vv?.addEventListener('scroll', updateViewport);
    window.addEventListener('resize', updateViewport);
    return () => {
      vv?.removeEventListener('resize', updateViewport);
      vv?.removeEventListener('scroll', updateViewport);
      window.removeEventListener('resize', updateViewport);
    };
  }, [isFocused]);

  // PRD v0.3.61 Part D4: Update active B/I/U/S/List highlights when cursor or selection changes
  useEffect(() => {
    if (!isFocused) return;
    document.addEventListener('selectionchange', syncFormatStates);
    return () => document.removeEventListener('selectionchange', syncFormatStates);
  }, [isFocused, syncFormatStates]);

  // Initialize editor content once
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;

    if (initialHtml) {
      el.innerHTML = sanitizeStickyHtml(initialHtml);
    } else if (initialContent) {
      // Convert plain text newlines to clean divs
      const safeLines = initialContent.split('\n');
      if (safeLines.length === 1) {
        el.textContent = safeLines[0];
      } else {
        el.innerHTML = safeLines.map(line => `<div>${line ? line.replace(/</g, '&lt;').replace(/>/g, '&gt;') : '<br>'}</div>`).join('');
      }
    } else {
      el.innerHTML = '';
    }

    if (autoFocus && !initialContent && !initialHtml) {
      el.focus();
    }
  }, []); // Run once on mount

  const handleInput = useCallback(() => {
    if (isComposingRef.current) return;
    const el = editorRef.current;
    if (!el) return;

    // innerText produces clean plain text with newlines
    const plainText = el.innerText.replace(/\r\n/g, '\n');
    const sanitizedHtml = sanitizeStickyHtml(el.innerHTML);

    onChange(plainText, sanitizedHtml);
  }, [onChange]);

  // Execute formatting command without losing focus/selection (Part D4)
  const execFormat = (cmd: 'bold' | 'italic' | 'underline' | 'strikeThrough' | 'insertUnorderedList') => {
    editorRef.current?.focus();
    document.execCommand(cmd, false);
    handleInput();
    syncFormatStates();
  };

  // Capture iOS native context-menu "Format -> Bold/Italic/Underline" edits even when onInput lags
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const onBeforeInput = (e: InputEvent) => {
      if (e.inputType?.startsWith('format')) {
        requestAnimationFrame(() => {
          handleInput();
          syncFormatStates();
        });
      }
    };
    el.addEventListener('beforeinput', onBeforeInput);
    return () => el.removeEventListener('beforeinput', onBeforeInput);
  }, [handleInput, syncFormatStates]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const isMeta = e.metaKey || e.ctrlKey;

    // Formatting shortcuts (Part G #1)
    if (isMeta && !e.shiftKey) {
      const key = e.key.toLowerCase();
      if (key === 'b') {
        e.preventDefault();
        execFormat('bold');
        return;
      }
      if (key === 'i') {
        e.preventDefault();
        execFormat('italic');
        return;
      }
      if (key === 'u') {
        e.preventDefault();
        execFormat('underline');
        return;
      }
    }

    // Strikethrough: ⌘⇧X / Ctrl+Shift+X or ⌘⇧S / Ctrl+Shift+S (Part G #1)
    if (isMeta && e.shiftKey) {
      const key = e.key.toLowerCase();
      if (key === 'x' || key === 's') {
        e.preventDefault();
        execFormat('strikeThrough');
        return;
      }
    }

    // Tab / Shift+Tab for indent (Part G #5 & v0.3.32 Part C2)
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        // Unindent: outdent block if possible
        document.execCommand('outdent', false);
      } else {
        // Indent with 2 spaces
        document.execCommand('insertText', false, '  ');
      }
      handleInput();
      return;
    }
  };

  // Paste handler: clean HTML & drop unsafe elements (Part G #3)
  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const clipboardData = e.clipboardData;
    const rawHtml = clipboardData.getData('text/html');
    const plainText = clipboardData.getData('text/plain');

    if (rawHtml) {
      const clean = sanitizeStickyHtml(rawHtml);
      document.execCommand('insertHTML', false, clean);
    } else if (plainText) {
      document.execCommand('insertText', false, plainText);
    }
    handleInput();
  };

  const toolbarNode = isFocused ? (
    <div
      className={
        keyboardMetrics.open
          ? 'py-1.5 px-2.5 flex items-center gap-1.5 backdrop-blur-md rounded-xl border shadow-lg transition-opacity duration-150'
          : 'sticky bottom-0 left-0 right-0 py-1 px-2 flex items-center gap-1.5 backdrop-blur-md rounded-xl border shadow-xs transition-opacity duration-150 z-10 self-start'
      }
      style={
        keyboardMetrics.open
          ? {
              position: 'fixed',
              top: `${keyboardMetrics.topPx}px`,
              left: '12px',
              right: '12px',
              zIndex: 9999,
              backgroundColor: `${c.paper}F2`,
              borderColor: `${c.muted}40`,
            }
          : {
              backgroundColor: `${c.paper}E6`,
              borderColor: `${c.muted}33`,
            }
      }
      onPointerDown={(e) => {
        e.preventDefault();
      }}
      onMouseDown={(e) => {
        // Prevent editor blur when tapping toolbar buttons
        e.preventDefault();
      }}
    >
      <button
        type="button"
        title="In đậm (⌘B / Ctrl+B)"
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => execFormat('bold')}
        className={`w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg border text-xs font-black transition-colors active:scale-95 ${
          activeFormats.bold ? 'bg-black/15 ring-1 ring-black/20' : 'hover:bg-black/5'
        }`}
        style={{ color: c.ink, borderColor: `${c.muted}40` }}
      >
        B
      </button>
      <button
        type="button"
        title="In nghiêng (⌘I / Ctrl+I)"
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => execFormat('italic')}
        className={`w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg border text-xs italic font-serif transition-colors active:scale-95 ${
          activeFormats.italic ? 'bg-black/15 ring-1 ring-black/20' : 'hover:bg-black/5'
        }`}
        style={{ color: c.ink, borderColor: `${c.muted}40` }}
      >
        I
      </button>
      <button
        type="button"
        title="Gạch chân (⌘U / Ctrl+U)"
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => execFormat('underline')}
        className={`w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg border text-xs underline font-semibold transition-colors active:scale-95 ${
          activeFormats.underline ? 'bg-black/15 ring-1 ring-black/20' : 'hover:bg-black/5'
        }`}
        style={{ color: c.ink, borderColor: `${c.muted}40` }}
      >
        U
      </button>
      <button
        type="button"
        title="Gạch ngang (⌘⇧X / Ctrl+Shift+X)"
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => execFormat('strikeThrough')}
        className={`w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg border text-xs line-through font-semibold transition-colors active:scale-95 ${
          activeFormats.strikeThrough ? 'bg-black/15 ring-1 ring-black/20' : 'hover:bg-black/5'
        }`}
        style={{ color: c.ink, borderColor: `${c.muted}40` }}
      >
        S
      </button>
      <button
        type="button"
        title="Danh sách gạch đầu dòng"
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => execFormat('insertUnorderedList')}
        className={`w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg border transition-colors active:scale-95 ${
          activeFormats.unorderedList ? 'bg-black/15 ring-1 ring-black/20' : 'hover:bg-black/5'
        }`}
        style={{ color: c.ink, borderColor: `${c.muted}40` }}
      >
        <List className="w-3.5 h-3.5" />
      </button>
    </div>
  ) : null;

  return (
    <div className="relative flex-1 flex flex-col min-h-[160px]">
      {/* ContentEditable rich editor */}
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        data-placeholder={placeholder}
        onInput={handleInput}
        onCompositionStart={() => { isComposingRef.current = true; }}
        onCompositionEnd={() => { isComposingRef.current = false; handleInput(); }}
        onFocus={() => {
          setIsFocused(true);
          syncFormatStates();
        }}
        onBlur={() => {
          setIsFocused(false);
          if (onBlur) onBlur();
        }}
        onKeyUp={syncFormatStates}
        onMouseUp={syncFormatStates}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        className="w-full flex-1 bg-transparent outline-none resize-none overflow-y-auto placeholder:opacity-50 text-[15px] leading-relaxed select-text font-normal whitespace-pre-wrap break-words empty:before:content-[attr(data-placeholder)] empty:before:opacity-40 empty:before:pointer-events-none [&_ul]:list-disc [&_ul]:pl-5"
        style={{ color: c.ink, minHeight: '140px' }}
      />

      {/* Render pinned toolbar via Portal to document.body when keyboard is visible so it never hides behind virtual keyboard */}
      {toolbarNode && (
        keyboardMetrics.open && typeof document !== 'undefined'
          ? createPortal(toolbarNode, document.body)
          : toolbarNode
      )}
    </div>
  );
};
