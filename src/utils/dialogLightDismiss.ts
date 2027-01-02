/**
 * Light-dismiss fallback for <dialog closedby="any"> on browsers without native support (e.g. Safari).
 * Checks both pointerdown and pointerup outside the dialog box so text-selection drags
 * that start inside an input and end on the backdrop never dismiss the dialog.
 */
export function useLightDismissFallback(
  dialog: HTMLDialogElement,
  onRequestClose?: () => void
): () => void {
  // With a callback the dialog uses closedby="closerequest", so outside presses are always handled here.
  if (!onRequestClose && 'closedBy' in HTMLDialogElement.prototype) {
    return () => {};
  }

  const isOutside = (e: PointerEvent) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  let pressedOutside = false;
  const onDown = (e: PointerEvent) => {
    pressedOutside = isOutside(e);
  };
  const onUp = (e: PointerEvent) => {
    if (pressedOutside && isOutside(e)) {
      // Wait until this press is over, or native light dismiss closes the confirmation it opens.
      if (onRequestClose) setTimeout(onRequestClose);
      else dialog.close();
    }
    pressedOutside = false;
  };

  dialog.addEventListener('pointerdown', onDown);
  dialog.addEventListener('pointerup', onUp);
  return () => {
    dialog.removeEventListener('pointerdown', onDown);
    dialog.removeEventListener('pointerup', onUp);
  };
}
