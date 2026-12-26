/**
 * Webflow Code Component: Class Registration
 *
 * Wraps the RegistrationWidget for use in the Webflow Designer.
 * Props are configurable in the Designer UI.
 */
import { declareComponent } from '@webflow/react';
import { props } from '@webflow/data-types';
import { shadowDomEmotionDecorator } from './lib/shadow-dom-emotion';
import { RegistrationWidget } from './RegistrationWidget';

export default declareComponent(RegistrationWidget, {
  name: 'Class Registration',
  description:
    'Registration and payment form for a Maple & Spruce class. Includes customer info, Square payment, discount codes, and confirmation.',
  decorators: [shadowDomEmotionDecorator],
  props: {
    classId: props.Text({
      name: 'Class ID',
      defaultValue: '',
    }),
    squareAppId: props.Text({
      name: 'Square App ID',
      defaultValue: '',
    }),
    squareLocationId: props.Text({
      name: 'Square Location ID',
      defaultValue: '',
    }),
    env: props.Variant({
      name: 'Environment',
      options: ['dev', 'prod'],
      defaultValue: 'prod',
    }),
    applePayCheckoutUrl: props.Text({
      name: 'Apple Pay Checkout URL',
      defaultValue: 'https://business.mapleandsprucefolkarts.com/apple-pay-checkout',
    }),
    showDigitalWallets: props.Variant({
      name: 'Digital Wallets',
      options: ['show', 'hide'],
      defaultValue: 'hide',
    }),
    // #301: "Have a gift card or class voucher?" at checkout. Off until turned on per page.
    giftCardsEnabled: props.Variant({
      name: 'Gift Cards',
      options: ['show', 'hide'],
      defaultValue: 'hide',
    }),
    // 'short': name, email and number of people first, the rest behind a link.
    formLayout: props.Variant({
      name: 'Form Layout',
      options: ['full', 'short'],
      defaultValue: 'full',
    }),
    // Bind to the class's "Spots Display" field: puts the form in the page's
    // own HTML instead of a spinner. See `lib/instant-form.ts`.
    spotsDisplay: props.Text({
      name: 'Spots Display',
      defaultValue: '',
    }),
    // The two "Text me" boxes.
    classTexts: props.Variant({
      name: 'Class Texts',
      options: ['show', 'hide'],
      defaultValue: 'hide',
    }),
  },
});
