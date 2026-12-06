/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Modal } from './UIPrimitives';

describe('Modal primitive', () => {
  afterEach(() => {
    cleanup();
  });

  it('traps focus and closes from Escape or the backdrop', () => {
    const onClose = vi.fn();
    render(
      <Modal titleId="dialog-title" onClose={onClose}>
        <h2 id="dialog-title">Dialog title</h2>
        <button type="button">Action</button>
      </Modal>
    );

    const dialog = screen.getByRole('dialog', { name: 'Dialog title' });
    expect(document.activeElement).toBe(dialog);

    const action = screen.getByRole('button', { name: 'Action' });
    action.focus();
    fireEvent.keyDown(action, { key: 'Tab' });
    expect(document.activeElement).toBe(action);

    fireEvent.mouseDown(dialog);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(dialog.parentElement as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
