import { TestBed } from '@angular/core/testing';
import { ToastService } from './toast.service';

describe('ToastService', () => {
  let service: ToastService;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.resetTestingModule();
    service = TestBed.inject(ToastService);
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it('adds an info toast by default and returns its id', () => {
    const id = service.addToast('Saved', undefined, 0);

    expect(id).toBeGreaterThan(0);
    expect(service.toasts()).toEqual([{ id, message: 'Saved', variant: 'info' }]);
  });

  it('adds a toast with the requested variant', () => {
    const id = service.addToast('Careful', 'warning', 0);

    expect(service.toasts()).toEqual([{ id, message: 'Careful', variant: 'warning' }]);
  });

  it('removes a toast by id', () => {
    const first = service.addToast('First', 'success', 0);
    const second = service.addToast('Second', 'danger', 0);

    service.removeToast(first);

    expect(service.toasts()).toEqual([{ id: second, message: 'Second', variant: 'danger' }]);
  });

  it('automatically removes a toast after the duration', () => {
    const id = service.addToast('Short lived', 'info', 1000);

    expect(service.toasts()).toHaveLength(1);

    vi.advanceTimersByTime(1000);

    expect(service.toasts().some(toast => toast.id === id)).toBe(false);
  });
});
