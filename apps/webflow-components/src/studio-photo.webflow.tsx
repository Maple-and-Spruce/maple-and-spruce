/**
 * Webflow Code Component: Studio Photo
 *
 * Wraps the StudioPhotoWidget for use in the Webflow Designer. Heading and
 * intro text are configurable from the Designer panel.
 */
import { declareComponent } from '@webflow/react';
import { props } from '@webflow/data-types';
import { shadowDomEmotionDecorator } from './lib/shadow-dom-emotion';
import { StudioPhotoWidget } from './StudioPhotoWidget';

export default declareComponent(StudioPhotoWidget, {
  name: 'Studio Photo Maker',
  description:
    'Lets visitors outline a piece in a real photo and download it on a plain background. Runs entirely in the browser, asking one question at a time, with no upload and no AI.',
  decorators: [shadowDomEmotionDecorator],
  props: {
    heading: props.Text({
      name: 'Heading',
      defaultValue: 'Studio Photo Maker',
    }),
    intro: props.Text({
      name: 'Intro text',
      defaultValue:
        'Put a photo of something you made on a clean, plain background. You make the choices, one at a time. No AI: it is your real photo, and it never leaves your device.',
    }),
  },
});
