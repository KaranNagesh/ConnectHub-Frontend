import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ToastContainerComponent } from './toast-container.component';
import { ToastService } from '../../services/toast.service';
import type { Toast } from '../../services/toast.service';

describe('ToastContainerComponent', () => {
  let fixture: ComponentFixture<ToastContainerComponent>;
  const toasts = signal<Toast[]>([]);
  const removeToast = vi.fn();

  beforeEach(async () => {
    toasts.set([]);
    removeToast.mockClear();

    await TestBed.configureTestingModule({
      imports: [ToastContainerComponent],
      providers: [
        {
          provide: ToastService,
          useValue: {
            toasts,
            removeToast,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ToastContainerComponent);
  });

  it('renders current toasts', () => {
    toasts.set([{ id: 1, message: 'Profile saved', variant: 'success' }]);
    fixture.detectChanges();

    const toast = fixture.nativeElement.querySelector('.toast') as HTMLElement;

    expect(toast.dataset['variant']).toBe('success');
    expect(toast.textContent).toContain('Profile saved');
  });

  it('removes a toast when the close button is clicked', () => {
    toasts.set([{ id: 7, message: 'Network failed', variant: 'danger' }]);
    fixture.detectChanges();

    const button = fixture.nativeElement.querySelector('.toast-close') as HTMLButtonElement;
    button.click();

    expect(removeToast).toHaveBeenCalledWith(7);
  });
});
