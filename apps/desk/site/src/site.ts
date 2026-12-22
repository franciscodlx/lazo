/** Mounts the family desk's assistant with the reference runtime. */
import { mountAssistant, mountVoiceTools, tr } from '@lazo/web-kit';

void mountAssistant({
  greeting: tr(
    'Tell me who you are looking for, in your own words and language. I will ask the shelters and hospitals, show you who may have them, and help you leave a request. The person decides whether to answer you.',
    'Dime a quién buscas, con tus palabras y en tu idioma. Pregunto a los albergues y hospitales, te muestro quién podría tenerle y te ayudo a dejar una solicitud. La persona decide si te responde.',
  ),
});

void mountVoiceTools();
