import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { jsPDF } from 'jspdf';

function isAndroidOrMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();

  window.setTimeout(() => {
    if (link.parentNode) {
      link.parentNode.removeChild(link);
    }
    URL.revokeObjectURL(url);
  }, 5000);
}

export async function savePdfDocument(
  doc: jsPDF,
  filename: string
): Promise<void> {
  // 1. Native Android / iOS (Capacitor APK): write to app cache and open native Share/Save dialog
  if (Capacitor.isNativePlatform()) {
    const dataUri = doc.output('datauristring');
    const commaIdx = dataUri.indexOf(',');
    const base64Data = commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : dataUri;

    const writeResult = await Filesystem.writeFile({
      path: filename,
      data: base64Data,
      directory: Directory.Cache,
      recursive: true,
    });

    await Share.share({
      title: filename,
      text: `Relatório PDF: ${filename}`,
      url: writeResult.uri,
      dialogTitle: 'Salvar ou compartilhar PDF',
    });
    return;
  }

  const blob = doc.output('blob');

  // 2. Android/Mobile web browser: prefer Web Share API with file when supported (WebView/Chrome mobile)
  if (isAndroidOrMobileBrowser() && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: 'application/pdf' });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: filename,
          files: [file],
        });
        return;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      // Fall through to standard Blob download if share fails
    }
  }

  // 3. Desktop browser (Windows / Mac / Linux) and fallback
  triggerBlobDownload(blob, filename);
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export async function saveTextFileDocument(
  content: string,
  filename: string,
  mimeType: string,
  dialogTitle = 'Salvar arquivo de backup'
): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const base64Data = utf8ToBase64(content);
    const writeResult = await Filesystem.writeFile({
      path: filename,
      data: base64Data,
      directory: Directory.Cache,
      recursive: true,
    });

    await Share.share({
      title: filename,
      text: `Backup completo: ${filename}`,
      url: writeResult.uri,
      dialogTitle,
    });
    return;
  }

  const blob = new Blob([content], { type: mimeType });

  if (
    isAndroidOrMobileBrowser() &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function'
  ) {
    try {
      const file = new File([blob], filename, { type: mimeType });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: filename,
          files: [file],
        });
        return;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
    }
  }

  triggerBlobDownload(blob, filename);
}
