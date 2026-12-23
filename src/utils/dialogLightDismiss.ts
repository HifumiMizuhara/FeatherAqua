/**
 * Light-dismiss fallback for <dialog closedby="any"> on browsers without native support (e.g. Safari).
 * Checks both pointerdown and pointerup outside the dialog box so text-selection drags
 * that start inside an input and end on the backdrop never dismiss the dialog.
 */
export function useLightDismissFallback(
  dialog: HTMLDialogElement,
  onRequestClose?: () => void
): () => void {
  if ('closedBy' in HTMLDialogElement.prototype) {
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
      if (onRequestClose) onRequestClose();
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
