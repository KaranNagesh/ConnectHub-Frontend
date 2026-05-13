import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { installCleanConsole } from './app/core/clean-console';

installCleanConsole();

bootstrapApplication(App, appConfig)
  .catch(() => {
    const message = document.createElement('div');
    message.style.padding = '24px';
    message.style.fontFamily = 'system-ui, sans-serif';
    message.textContent = 'ConnectHub could not start. Please refresh the page.';
    document.body.replaceChildren(message);
  });
