// Shared interfaces
export * from './lib/payee';
export * from './lib/gallery-image';

// Domain types
export * from './lib/artist';
export * from './lib/category';
export * from './lib/product';
export * from './lib/product-photos';
export * from './lib/walkthrough-photos';
export * from './lib/product-readiness';
export * from './lib/inventory-import';
export * from './lib/product-split';
export * from './lib/register-code';
export * from './lib/sale';
export * from './lib/payout';
export * from './lib/inventory-movement';
export * from './lib/sync-conflict';

// Phase 5: Etsy Integration
export * from './lib/etsy';
export * from './lib/etsy-import';

// Phase 3: Classes & Workshops
export * from './lib/instructor';
export * from './lib/class';
export * from './lib/class-description';
export * from './lib/schedule-format';
export * from './lib/local-days';
export * from './lib/class-category';
export * from './lib/registration';
export * from './lib/us-phone';
export * from './lib/apple-pay-handoff';
export * from './lib/registration-activity';
export * from './lib/registration-move';
export * from './lib/free-cancellation';
export * from './lib/cancellation-reason';
export * from './lib/pos-sale-request';
export * from './lib/pos-lesson-attribution';
export * from './lib/pos-lesson-config';
export * from './lib/discount';
export * from './lib/tax';
export * from './lib/customer-facing-message';
export * from './lib/repeat-registration';
export * from './lib/music-together-repeat-signup';
export * from './lib/class-waitlist';
export * from './lib/waitlist-follow-up';

// Phase 4: Music Lessons
export * from './lib/student';
export * from './lib/lesson';
export * from './lib/lesson-block';
export * from './lib/lesson-block-slot';
export * from './lib/lesson-inquiry';
export * from './lib/inquiry-to-student';
export * from './lib/hope-submission';
export * from './lib/needs-attention';
export * from './lib/class-planning';
export * from './lib/inbox';
export * from './lib/student-lesson-schedule';
export * from './lib/lesson-billing-rule';
export * from './lib/lesson-billing-state';
export * from './lib/square-idempotency-key';
export * from './lib/lesson-scheduled-charge';
export * from './lib/openings';
export * from './lib/day-column';
export * from './lib/square-card-match';
export * from './lib/lesson-charge-view';
export * from './lib/student-billing-view';
export * from './lib/lesson-prepayment';
export * from './lib/lesson-payment-state';
export * from './lib/next-lessons';
export * from './lib/push-lessons-back';
export * from './lib/instruments-config';
export * from './lib/invoice';
export * from './lib/lesson-invoice';
export * from './lib/hope-product';
export * from './lib/hope-order';
export * from './lib/lesson-rates-config';
export * from './lib/business-payment-config';
export * from './lib/teacher-payout';
export * from './lib/class-instructor-payout';
export * from './lib/class-instructor-payment';

// Phase 4.5: Calendar
export * from './lib/calendar-event';
export * from './lib/calendar-embed-config';
export * from './lib/room';
export * from './lib/room-conflict';

// Agreements & Waivers
export * from './lib/agreement-template';
export * from './lib/agreement-request';
export * from './lib/signed-agreement';
export * from './lib/agreement-acknowledgments';

// Craft Club (recurring studio-access membership)
export * from './lib/craft-club-member';

// Music Together (separate-business early-childhood music program)
export * from './lib/music-together-semester';
export * from './lib/music-together-section';
export * from './lib/music-together-registration';
export * from './lib/music-together-pricing';
export * from './lib/music-together-scheduled-charge';
export * from './lib/music-together-waitlist';
export * from './lib/music-together-demo';
export * from './lib/music-together-demo-rsvp';
export * from './lib/music-together-interest';
export * from './lib/music-together-licensee';

// Gift cards (Square-owned balances)
export * from './lib/gift-card';
export * from './lib/gift-card-redemption';
export * from './lib/gift-card-purchase';
export * from './lib/gift-card-admin';
export * from './lib/gift-certificate-item';
export * from './lib/gift-certificate-print';
export * from './lib/gift-certificate-code';

// User & role administration
export * from './lib/app-user';

// State management
export * from './lib/request-state';
export * from './lib/class-calendar';
export * from './lib/product-pipeline';
export * from './lib/work-shift';
export * from './lib/sales-summary';
