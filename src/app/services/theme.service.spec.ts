import { TestBed } from '@angular/core/testing';
import { ThemeService } from './theme.service';

describe('ThemeService', () => {
  const storageKey = 'connecthub-theme';

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.colorScheme = '';
    TestBed.resetTestingModule();
  });

  function mockPreferredDark(matches: boolean): void {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({ matches }),
    });
  }

  function flushEffects(): void {
    TestBed.tick();
  }

  it('uses a saved theme and writes it to the document', () => {
    localStorage.setItem(storageKey, 'dark');

    const service = TestBed.inject(ThemeService);
    flushEffects();

    expect(service.theme()).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(localStorage.getItem(storageKey)).toBe('dark');
  });

  it('falls back to the system preference when no saved theme exists', () => {
    mockPreferredDark(true);

    const service = TestBed.inject(ThemeService);
    flushEffects();

    expect(service.theme()).toBe('dark');
  });

  it('defaults to light when there is no saved or dark system preference', () => {
    mockPreferredDark(false);

    const service = TestBed.inject(ThemeService);
    flushEffects();

    expect(service.theme()).toBe('light');
  });

  it('sets and toggles the theme', () => {
    mockPreferredDark(false);
    const service = TestBed.inject(ThemeService);

    service.setTheme('dark');
    flushEffects();
    expect(service.theme()).toBe('dark');
    expect(localStorage.getItem(storageKey)).toBe('dark');

    service.toggle();
    flushEffects();
    expect(service.theme()).toBe('light');
    expect(localStorage.getItem(storageKey)).toBe('light');
  });
});
