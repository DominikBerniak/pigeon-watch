import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChatExpandButton } from './chat-expand-button';

describe('ChatExpandButton', () => {
  let fixture: ComponentFixture<ChatExpandButton>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
  });

  afterEach(() => {
    fixture.destroy();
    document.body.querySelectorAll('.pw-tooltip').forEach((bubble) => bubble.remove());
  });

  async function render(expanded?: boolean): Promise<HTMLButtonElement> {
    fixture = TestBed.createComponent(ChatExpandButton);

    if (expanded !== undefined) fixture.componentRef.setInput('expanded', expanded);

    await fixture.whenStable();

    return (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'button.message-thread__expand',
    )!;
  }

  function tooltipOf(button: HTMLButtonElement): string | null | undefined {
    button.dispatchEvent(new MouseEvent('mouseenter'));

    const text = document.body.querySelector('.pw-tooltip')?.textContent;

    button.dispatchEvent(new MouseEvent('mouseleave'));

    return text;
  }

  it('offers full screen with the maximize glyph by default', async () => {
    const button = await render();

    expect(button.getAttribute('type')).toBe('button');
    expect(button.getAttribute('aria-label')).toBe('Open in full screen');
    expect(tooltipOf(button)).toBe('Open in full screen');
    expect(button.querySelector('.message-thread__maximize-glyph')).not.toBeNull();
    expect(button.querySelector('.message-thread__close-glyph')).toBeNull();
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(button.querySelector('svg')?.getAttribute('focusable')).toBe('false');
  });

  it('offers Close with the close glyph while expanded', async () => {
    const button = await render(true);

    expect(button.getAttribute('aria-label')).toBe('Close');
    expect(tooltipOf(button)).toBe('Close');
    expect(button.querySelector('.message-thread__close-glyph')).not.toBeNull();
    expect(button.querySelector('.message-thread__maximize-glyph')).toBeNull();
  });

  it('switches its label and glyph when expanded changes', async () => {
    const button = await render(false);

    fixture.componentRef.setInput('expanded', true);
    await fixture.whenStable();

    expect(button.getAttribute('aria-label')).toBe('Close');
    expect(button.querySelector('.message-thread__close-glyph')).not.toBeNull();
  });

  it('emits pressed on click in both states', async () => {
    const button = await render();
    const pressed = vi.fn();

    fixture.componentInstance.pressed.subscribe(pressed);
    button.click();

    expect(pressed).toHaveBeenCalledOnce();

    fixture.componentRef.setInput('expanded', true);
    await fixture.whenStable();
    button.click();

    expect(pressed).toHaveBeenCalledTimes(2);
  });
});
