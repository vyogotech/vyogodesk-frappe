import { createElement } from 'react';
import { Sparkles } from 'lucide-react';
import { defineExtension, type ExtensionHost } from 'vyogodesk-frappe/sdk';
import { CustomTaskList, StarterOverviewPage } from './views/StarterViews';

export const starterExtension = defineExtension({
  name: 'acme-starter',
  apiVersion: '1.0',
  setup(host: ExtensionHost) {
    // 1. Configure the app shell (allowed only for bundled extensions)
    host.shell.configure({
      brand: {
        name: 'Acme Ops',
        subtitle: 'Operations Suite',
        logo: createElement(Sparkles, { className: 'h-4 w-4 text-primary' }),
      },
      homeRoute: '/app/overview',
      rail: 'hidden',
      aiChatBar: false,
      theme: {
        cssVars: {
          '--primary': '221 83% 53%',
          '--primary-foreground': '0 0% 100%',
        },
      },
    });

    // 2. Register a custom route and matching navigation link
    host.routes.add({
      path: '/app/overview',
      element: createElement(StarterOverviewPage),
    });

    host.nav.addItem({
      label: 'Overview',
      icon: 'layout-dashboard',
      route: '/app/overview',
    });

    // 3. Override a DocType list view and lock User records to read-only by default
    host.doctypes.registerList('Task', CustomTaskList);
    host.doctypes.setDefaultView('User', 'readonly');

    // 4. Add a command-palette (⌘K) shortcut
    host.commands.add({
      label: 'Go to Acme Overview',
      group: 'Navigation',
      onRun: () => {
        window.location.assign('/app/overview');
      },
    });
  },
});

export default starterExtension;
