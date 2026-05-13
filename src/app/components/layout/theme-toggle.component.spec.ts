import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ThemeToggleComponent } from './theme-toggle.component';
import { ThemeService } from '../../services/theme.service';

describe('ThemeToggleComponent', () => {
  let fixture: ComponentFixture<ThemeToggleComponent>;
  let toggle: ReturnType<typeof vi.fn>;
  const theme = signal<'light' | 'dark'>('light');

  beforeEach(async () => {
    toggle = vi.fn(() => theme.update(value => value === 'light' ? 'dark' : 'light'));

    await TestBed.configureTestingModule({
      imports: [ThemeToggleComponent],
      providers: [
        {
          provide: ThemeService,
          useValue: {
            theme,
            toggle,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ThemeToggleComponent);
  });

  it('renders the light-mode title and compact class', () => {
    fixture.componentInstance.compact = true;
    fixture.detectChanges();

    const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;

    expect(button.title).toBe('Switch to dark mode');
    expect(button.classList.contains('compact')).toBe(true);
  });

  it('toggles the theme when clicked and updates the title', () => {
    fixture.detectChanges();

    const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    button.click();
    fixture.detectChanges();

    expect(toggle).toHaveBeenCalledOnce();
    expect(button.title).toBe('Switch to light mode');
  });
});
