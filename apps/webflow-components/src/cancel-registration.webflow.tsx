/**
 * Webflow Code Component: Cancel Registration
 *
 * Wraps CancelRegistrationWidget for the Webflow Designer. Place it on the
 * public /cancel page, which the class confirmation page and email link to
 * with `?confirmation=` filled in. Before a class's free cancellation date a
 * customer can cancel and be refunded; after it the page only shows how to reach
 * Katie.
 */
import { declareComponent } from '@webflow/react';
import { props } from '@webflow/data-types';
import { shadowDomEmotionDecorator } from './lib/shadow-dom-emotion';
import { CancelRegistrationWidget } from './CancelRegistrationWidget';

export default declareComponent(CancelRegistrationWidget, {
  name: 'Cancel Registration',
  description:
    'Class cancellations. A customer enters their confirmation number and email; before the free cancellation date (two weeks before the class) they can cancel for a full refund.',
  decorators: [shadowDomEmotionDecorator],
  props: {
    env: props.Variant({
      name: 'Environment',
      options: ['dev', 'prod'],
      defaultValue: 'prod',
    }),
  },
});
