/** Mounts the portal's assistant with the reference runtime. */
import { mountAssistant, mountVoiceTools, tr } from '@lazo/web-kit';

void mountAssistant({
  greeting: tr(
    'Tell me what you can bring or how you want to help. I check what each shelter asked for today, and where they asked people not to bring something.',
    'Dime qué puedes llevar o cómo quieres ayudar. Reviso lo que cada albergue pidió hoy y dónde pidieron no llevar algo.',
  ),
});

void mountVoiceTools();
