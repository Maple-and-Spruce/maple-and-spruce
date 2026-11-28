import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  generateClassSlug,
  mapClassToFieldData,
  ClassService,
} from './class.service';
import type { ClassSession, PublishableClass } from '@maple/ts/domain';
import { formatSessions } from '@maple/ts/domain';

// CI's nx-esbuild typecheck pulls these spec files into the apps/functions-*
// programs, where contextual typing for the literal `[{ dateTime: ... }]`
// doesn't always widen the array to the non-empty `[T, ...T[]]` tuple
// PublishableClass requires. Declaring the literal with an explicit tuple
// type sidesteps the inconsistency.
const oneSession: [ClassSession, ...ClassSession[]] = [
  { dateTime: new Date('2026-05-15T14:00:00.000Z') },
];

describe('generateClassSlug', () => {
  it('converts name to lowercase with hyphens', () => {
    expect(generateClassSlug('Pottery 101')).toBe('pottery-101');
  });

  it('removes special characters', () => {
    expect(generateClassSlug("Beginner's Knitting")).toBe('beginner-s-knitting');
    expect(generateClassSlug('Weaving & Dyeing')).toBe('weaving-dyeing');
  });

  it('handles multiple spaces and hyphens', () => {
    expect(generateClassSlug('Intro to  Woodworking')).toBe(
      'intro-to-woodworking'
    );
    expect(generateClassSlug('---Test Class---')).toBe('test-class');
  });

  it('handles empty strings', () => {
    expect(generateClassSlug('')).toBe('');
  });
});

describe('mapClassToFieldData', () => {
  const mockClass: PublishableClass = {
    id: 'class-abc',
    name: 'Pottery 101',
    description: 'Learn the basics of pottery',
    shortDescription: 'Intro to pottery',
    instructorId: 'inst-1',
    sessions: oneSession,
    durationMinutes: 120,
    capacity: 10,
    priceCents: 4500,
    imageUrl: 'https://storage.example.com/pottery.jpg',
    categoryId: 'cat-1',
    skillLevel: 'beginner',
    status: 'published',
    location: 'Main Studio',
    materialsIncluded: 'Clay, glazes, tools',
    whatToBring: 'Apron, towel',
    minimumAge: 12,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
  };

  it('maps required fields', () => {
    const result = mapClassToFieldData(mockClass, { isDev: false });

    expect(result['firebase-id']).toBe('class-abc');
    expect(result.name).toBe('Pottery 101');
    expect(result.slug).toBe('pottery-101');
    expect(result['is-dev-environment']).toBe(false);
    expect(result['date-time']).toBe('2026-05-15T14:00:00.000Z');
    expect(result['duration-minutes']).toBe(120);
    expect(result['price-cents']).toBe(4500);
    expect(result.capacity).toBe(10);
  });

  it('formats date and time display in Eastern time', () => {
    // mockClass session is 2026-05-15T14:00:00.000Z = 10:00 AM Eastern (EDT)
    const result = mapClassToFieldData(mockClass, { isDev: false });
    const expected = formatSessions(
      [{ dateTime: new Date('2026-05-15T14:00:00.000Z') }],
      'America/New_York'
    );
    expect(result['date-display']).toBe(expected.dateDisplay);
    expect(result['time-display']).toBe(expected.timeDisplay);
  });

  it('formats price display correctly', () => {
    expect(mapClassToFieldData(mockClass, { isDev: false })['price-display']).toBe('$45');

    const freeClass = { ...mockClass, priceCents: 0 };
    expect(mapClassToFieldData(freeClass, { isDev: false })['price-display']).toBe('Free');

    const decimalClass = { ...mockClass, priceCents: 4550 };
    expect(mapClassToFieldData(decimalClass, { isDev: false })['price-display']).toBe('$45.50');
  });

  it('formats duration display correctly', () => {
    expect(mapClassToFieldData(mockClass, { isDev: false })['duration-display']).toBe('2 hours');

    const oneHour = { ...mockClass, durationMinutes: 60 };
    expect(mapClassToFieldData(oneHour, { isDev: false })['duration-display']).toBe('1 hour');

    const ninety = { ...mockClass, durationMinutes: 90 };
    expect(mapClassToFieldData(ninety, { isDev: false })['duration-display']).toBe('1.5 hours');

    const short = { ...mockClass, durationMinutes: 45 };
    expect(mapClassToFieldData(short, { isDev: false })['duration-display']).toBe('45 min');
  });

  it('appends "each" to duration when class has multiple sessions', () => {
    const multiSessionDates = [
      { dateTime: new Date('2026-05-31T17:00:00.000Z') },
      { dateTime: new Date('2026-06-07T17:00:00.000Z') },
      { dateTime: new Date('2026-06-14T17:00:00.000Z') },
    ] satisfies [ClassSession, ...ClassSession[]];
    const multiSession: PublishableClass = {
      ...mockClass,
      durationMinutes: 90,
      sessions: multiSessionDates,
    };
    expect(mapClassToFieldData(multiSession, { isDev: false })['duration-display']).toBe(
      '1.5 hours each'
    );

    const multiSessionShort: PublishableClass = {
      ...multiSession,
      durationMinutes: 45,
    };
    expect(mapClassToFieldData(multiSessionShort, { isDev: false })['duration-display']).toBe(
      '45 min each'
    );
  });

  it('writes session-count for a single-session class', () => {
    const fieldData = mapClassToFieldData(mockClass, { isDev: false });
    expect(fieldData['session-count']).toBe(1);
  });

  it('writes session-count for a multi-session series', () => {
    const series: PublishableClass = {
      ...mockClass,
      sessions: [
        { dateTime: new Date('2026-05-31T17:00:00.000Z') },
        { dateTime: new Date('2026-06-07T17:00:00.000Z') },
        { dateTime: new Date('2026-06-14T17:00:00.000Z') },
        { dateTime: new Date('2026-06-21T17:00:00.000Z') },
        { dateTime: new Date('2026-06-28T17:00:00.000Z') },
        { dateTime: new Date('2026-07-05T17:00:00.000Z') },
      ] satisfies [ClassSession, ...ClassSession[]],
    };
    expect(mapClassToFieldData(series, { isDev: false })['session-count']).toBe(6);
  });

  it('formats spots display correctly', () => {
    expect(
      mapClassToFieldData(mockClass, { isDev: false, registrationCount: 9 })['spots-display']
    ).toBe('1 spot remaining');

    expect(
      mapClassToFieldData(mockClass, { isDev: false, registrationCount: 3 })['spots-display']
    ).toBe('7 spots remaining');

    expect(
      mapClassToFieldData(mockClass, { isDev: false, registrationCount: 10 })['spots-display']
    ).toBe('Waitlist Available');
  });

  it('sets isDev flag correctly', () => {
    const result = mapClassToFieldData(mockClass, { isDev: true });
    expect(result['is-dev-environment']).toBe(true);
  });

  it('calculates spots remaining from registration count', () => {
    const result = mapClassToFieldData(mockClass, {
      isDev: false,
      registrationCount: 3,
    });
    expect(result['spots-remaining']).toBe(7);
  });

  it('defaults spots remaining to full capacity when no registration count', () => {
    const result = mapClassToFieldData(mockClass, { isDev: false });
    expect(result['spots-remaining']).toBe(10);
  });

  it('maps skill level with proper capitalization', () => {
    expect(
      mapClassToFieldData(mockClass, { isDev: false })['skill-level']
    ).toBe('Beginner');

    const advancedClass = { ...mockClass, skillLevel: 'all-levels' as const };
    expect(
      mapClassToFieldData(advancedClass, { isDev: false })['skill-level']
    ).toBe('All Levels');
  });

  it('sends the description as rich text HTML', () => {
    const result = mapClassToFieldData(
      {
        ...mockClass,
        description:
          'No sewing needed!\n\nBring:\nAn apron\nA **sturdy** towel & a *smile*',
      },
      { isDev: false }
    );

    expect(result.description).toBe(
      '<p>No sewing needed!</p>' +
        '<p>Bring:<br>An apron<br>A <strong>sturdy</strong> towel &amp; a <em>smile</em></p>'
    );
  });

  it('includes optional fields when present', () => {
    const result = mapClassToFieldData(mockClass, {
      isDev: false,
      instructorName: 'Jane Doe',
      instructorBio: 'Jane has been teaching pottery for 15 years.',
      instructorImage: 'https://storage.example.com/instructors/jane.jpg',
      categoryName: 'Ceramics',
    });

    expect(result['short-description']).toBe('Intro to pottery');
    expect(result.description).toBe('<p>Learn the basics of pottery</p>');
    expect(result.location).toBe('Main Studio');
    expect(result['materials-included']).toBe('Clay, glazes, tools');
    expect(result['what-to-bring']).toBe('Apron, towel');
    expect(result['minimum-age']).toBe(12);
    expect(result['instructor-name']).toBe('Jane Doe');
    expect(result['instructor-bio']).toBe(
      'Jane has been teaching pottery for 15 years.'
    );
    expect(result['instructor-image']).toEqual({
      url: 'https://storage.example.com/instructors/jane.jpg',
      alt: 'Jane Doe profile photo',
    });
    expect(result['category-name']).toBe('Ceramics');
    expect(result['class-image']).toEqual({
      url: 'https://storage.example.com/pottery.jpg',
      alt: 'Pottery 101 class image',
    });
  });

  // Cards bind to `class-thumbnail`; Webflow serves CMS images as stored.
  it('sends the card-sized thumbnail when the class has one', () => {
    const result = mapClassToFieldData(
      {
        ...mockClass,
        thumbnailUrl: 'https://storage.example.com/pottery_thumb.jpg',
      },
      { isDev: false }
    );

    expect(result['class-thumbnail']).toEqual({
      url: 'https://storage.example.com/pottery_thumb.jpg',
      alt: 'Pottery 101 class image',
    });
  });

  it('falls back to the full image so a card without a thumbnail is never blank', () => {
    const result = mapClassToFieldData(mockClass, { isDev: false });

    expect(result['class-thumbnail']).toEqual({
      url: 'https://storage.example.com/pottery.jpg',
      alt: 'Pottery 101 class image',
    });
  });

  it('sets is-full only when no spots remain', () => {
    // Webflow conditional visibility isn't API-authorable, so the sold-out
    // related-classes block binds its visibility to this switch instead.
    expect(
      mapClassToFieldData(mockClass, { isDev: false, registrationCount: 3 })[
        'is-full'
      ]
    ).toBe(false);
    expect(
      mapClassToFieldData(mockClass, { isDev: false, registrationCount: 10 })[
        'is-full'
      ]
    ).toBe(true);
    // Overbooked classes are still full, not "un-full".
    expect(
      mapClassToFieldData(mockClass, { isDev: false, registrationCount: 12 })[
        'is-full'
      ]
    ).toBe(true);
  });

  it('always writes is-featured, so un-featuring clears it on the page', () => {
    expect(
      mapClassToFieldData({ ...mockClass, isFeatured: true }, { isDev: false })[
        'is-featured'
      ]
    ).toBe(true);
    expect(
      mapClassToFieldData({ ...mockClass, isFeatured: false }, { isDev: false })[
        'is-featured'
      ]
    ).toBe(false);
    // Classes created before the field existed have no value at all.
    expect(
      mapClassToFieldData({ ...mockClass, isFeatured: undefined }, { isDev: false })[
        'is-featured'
      ]
    ).toBe(false);
  });

  it('maps categoryWebflowItemId to the category Reference field', () => {
    // This reference is what lets the class template page filter a Collection
    // List to "other classes in this class's category" — a plain-text
    // category-name cannot express that filter.
    const result = mapClassToFieldData(mockClass, {
      isDev: false,
      categoryName: 'Ceramics',
      categoryWebflowItemId: 'wf-cat-1',
    });

    expect(result['category']).toBe('wf-cat-1');
  });

  it('leaves the category reference untouched when the item ID is unknown', () => {
    // Writing an empty value here would clear a previously-linked reference and
    // silently empty that class's related list on the live site.
    const result = mapClassToFieldData(mockClass, {
      isDev: false,
      categoryName: 'Ceramics',
    });

    expect(result).not.toHaveProperty('category');
  });

  it('uses fallback alt text for instructor image when no name provided', () => {
    const result = mapClassToFieldData(mockClass, {
      isDev: false,
      instructorImage: 'https://storage.example.com/instructors/jane.jpg',
    });

    expect(result['instructor-image']).toEqual({
      url: 'https://storage.example.com/instructors/jane.jpg',
      alt: 'Instructor profile photo',
    });
  });

  it('omits optional fields when not present', () => {
    const minimalClass: PublishableClass = {
      id: 'class-min',
      name: 'Basic Class',
      description: 'A basic class',
      sessions: [
        { dateTime: new Date('2026-06-01T10:00:00.000Z') },
      ] satisfies [ClassSession, ...ClassSession[]],
      durationMinutes: 60,
      capacity: 8,
      priceCents: 2500,
      skillLevel: 'all-levels',
      status: 'published',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = mapClassToFieldData(minimalClass, { isDev: false });

    expect(result['short-description']).toBeUndefined();
    expect(result['class-image']).toBeUndefined();
    expect(result['class-thumbnail']).toBeUndefined();
    expect(result.location).toBeUndefined();
    expect(result['materials-included']).toBeUndefined();
    expect(result['what-to-bring']).toBeUndefined();
    expect(result['minimum-age']).toBeUndefined();
    expect(result['instructor-name']).toBeUndefined();
    expect(result['instructor-bio']).toBeUndefined();
    expect(result['instructor-image']).toBeUndefined();
    expect(result['category-name']).toBeUndefined();
    expect(result['class-gallery']).toBeUndefined();
  });

  it('maps galleryImages to the class-gallery MultiImage field', () => {
    const classWithGallery: PublishableClass = {
      ...mockClass,
      galleryImages: [
        {
          url: 'https://storage.example.com/g1.jpg',
          alt: 'Hands centering clay on the wheel',
        },
        {
          url: 'https://storage.example.com/g2.jpg',
          alt: 'Finished bowls on a drying rack',
        },
      ],
    };

    const result = mapClassToFieldData(classWithGallery, { isDev: false });

    expect(result['class-gallery']).toEqual([
      {
        url: 'https://storage.example.com/g1.jpg',
        alt: 'Hands centering clay on the wheel',
      },
      {
        url: 'https://storage.example.com/g2.jpg',
        alt: 'Finished bowls on a drying rack',
      },
    ]);
  });

  it('omits class-gallery when galleryImages is empty', () => {
    const result = mapClassToFieldData(
      { ...mockClass, galleryImages: [] },
      { isDev: false }
    );

    expect(result['class-gallery']).toBeUndefined();
  });
});

describe('mapClassToFieldData: private hours', () => {
  // Five hours over two Eastern days. The 10 PM hour on Jun 15 is already
  // Jun 16 in UTC, so a UTC day split would list three dates, not two.
  const hours: [ClassSession, ...ClassSession[]] = [
    { dateTime: new Date('2030-06-15T14:00:00.000Z') }, // Jun 15, 10 AM ET
    { dateTime: new Date('2030-06-15T15:00:00.000Z') }, // Jun 15, 11 AM ET
    { dateTime: new Date('2030-06-15T16:00:00.000Z') }, // Jun 15, 12 PM ET
    { dateTime: new Date('2030-06-16T02:00:00.000Z') }, // Jun 15, 10 PM ET
    { dateTime: new Date('2030-06-16T14:00:00.000Z') }, // Jun 16, 10 AM ET
  ];

  const privateClass: PublishableClass = {
    id: 'class-ph',
    name: 'Private Pottery Hour',
    description: 'Your group, our studio.',
    sessions: hours,
    format: 'privateHours',
    durationMinutes: 60,
    capacity: 8,
    priceCents: 6000,
    skillLevel: 'all-levels',
    status: 'published',
    createdAt: new Date('2030-01-01'),
    updatedAt: new Date('2030-01-01'),
  };

  const map = (registrationCount?: number, overrides: Partial<PublishableClass> = {}) =>
    mapClassToFieldData(
      { ...privateClass, ...overrides },
      { isDev: false, registrationCount }
    );

  it('counts open hours, not seats', () => {
    const result = map(2);
    expect(result['spots-remaining']).toBe(3);
    expect(result['spots-display']).toBe('3 slots open');
    expect(result['is-full']).toBe(false);
  });

  it('treats every hour as open when there are no registrations', () => {
    expect(map()['spots-remaining']).toBe(5);
    expect(map()['spots-display']).toBe('5 slots open');
  });

  it('says "1 slot open" for the last slot', () => {
    expect(map(4)['spots-display']).toBe('1 slot open');
  });

  it('is full with a waitlist when every hour is taken', () => {
    const result = map(5);
    expect(result['spots-remaining']).toBe(0);
    expect(result['spots-display']).toBe('Waitlist Available');
    expect(result['is-full']).toBe(true);
  });

  it('prices per group', () => {
    expect(map()['price-display']).toBe('$60 per group');
  });

  it('shows a free private hour as "Free"', () => {
    expect(map(0, { priceCents: 0 })['price-display']).toBe('Free');
  });

  it('shows the duration without " each"', () => {
    expect(map()['duration-display']).toBe('1 hour');
  });

  it('is one visit, not a series', () => {
    expect(map()['session-count']).toBe(1);
  });

  it('lists each Eastern day once', () => {
    expect(map()['date-display']).toMatch(/^Jun\s15, Jun\s16$/);
  });

  it('asks the visitor to choose an hour', () => {
    expect(map()['time-display']).toBe('Choose your hour');
  });

  it('leaves a seats class with the same sessions unchanged', () => {
    const result = mapClassToFieldData(
      { ...privateClass, format: 'seats' },
      { isDev: false, registrationCount: 2 }
    );
    expect(result['spots-remaining']).toBe(6);
    expect(result['spots-display']).toBe('6 spots remaining');
    expect(result['price-display']).toBe('$60');
    expect(result['duration-display']).toBe('1 hour each');
    expect(result['session-count']).toBe(5);
    const expected = formatSessions(hours, 'America/New_York');
    expect(result['date-display']).toBe(expected.dateDisplay);
    expect(result['time-display']).toBe(expected.timeDisplay);
  });
});

// ── ClassService tests ──────────────────────────────────────────────────

describe('ClassService', () => {
  const COLLECTION_ID = 'col-classes-123';

  // Mock Webflow client
  const mockClient = {
    collections: {
      items: {
        listItems: vi.fn(),
        listItemsLive: vi.fn(),
        getItem: vi.fn(),
        createItem: vi.fn(),
        updateItem: vi.fn(),
        deleteItem: vi.fn(),
        deleteItemLive: vi.fn(),
        deleteItemsLive: vi.fn(),
        updateItems: vi.fn(),
        publishItem: vi.fn(),
      },
    },
  };

  let service: ClassService;

  const mockClass: PublishableClass = {
    id: 'class-abc',
    name: 'Pottery 101',
    description: 'Learn the basics of pottery',
    shortDescription: 'Intro to pottery',
    instructorId: 'inst-1',
    sessions: oneSession,
    durationMinutes: 120,
    capacity: 10,
    priceCents: 4500,
    imageUrl: 'https://storage.example.com/pottery.jpg',
    categoryId: 'cat-1',
    skillLevel: 'beginner',
    status: 'published',
    location: 'Main Studio',
    materialsIncluded: 'Clay, glazes, tools',
    whatToBring: 'Apron, towel',
    minimumAge: 12,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    service = new ClassService(mockClient as any, COLLECTION_ID);
  });

  describe('syncClass', () => {
    it('creates a new Webflow item when class does not exist', async () => {
      // findByFirebaseId returns nothing
      mockClient.collections.items.listItems.mockResolvedValue({ items: [] });
      // Webflow auto-suffixed the slug on create — capture the real value.
      mockClient.collections.items.createItem.mockResolvedValue({
        id: 'wf-new-item',
        fieldData: { slug: 'pottery-101-9f2a1' },
      });

      const result = await service.syncClass({
        classEntity: mockClass,
        publish: false,
        isDev: false,
      });

      expect(result).toEqual({
        success: true,
        webflowItemId: 'wf-new-item',
        webflowSlug: 'pottery-101-9f2a1',
        isNew: true,
      });
      expect(mockClient.collections.items.createItem).toHaveBeenCalledWith(
        COLLECTION_ID,
        expect.objectContaining({
          isArchived: false,
          isDraft: false,
          fieldData: expect.objectContaining({
            'firebase-id': 'class-abc',
            name: 'Pottery 101',
          }),
        })
      );
    });

    it('creates a DEV item as a draft so a full-site publish never makes it live', async () => {
      mockClient.collections.items.listItems.mockResolvedValue({ items: [] });
      mockClient.collections.items.createItem.mockResolvedValue({
        id: 'wf-dev-item',
        fieldData: { slug: 'pottery-101-dev' },
      });

      await service.syncClass({
        classEntity: mockClass,
        publish: false,
        isDev: true,
      });

      expect(mockClient.collections.items.createItem).toHaveBeenCalledWith(
        COLLECTION_ID,
        expect.objectContaining({ isDraft: true })
      );
      expect(mockClient.collections.items.publishItem).not.toHaveBeenCalled();
    });

    it('updates an existing Webflow item when class already exists', async () => {
      mockClient.collections.items.listItems.mockResolvedValue({
        items: [
          {
            id: 'wf-existing',
            fieldData: { 'firebase-id': 'class-abc' },
          },
        ],
      });
      // Update response echoes the item's existing (unchanged) slug.
      mockClient.collections.items.updateItem.mockResolvedValue({
        fieldData: { slug: 'pottery-101-9f2a1' },
      });

      const result = await service.syncClass({
        classEntity: mockClass,
        publish: false,
        isDev: false,
        instructorName: 'Jane Doe',
        categoryName: 'Ceramics',
        registrationCount: 3,
      });

      expect(result).toEqual({
        success: true,
        webflowItemId: 'wf-existing',
        webflowSlug: 'pottery-101-9f2a1',
        isNew: false,
      });
      expect(mockClient.collections.items.updateItem).toHaveBeenCalledWith(
        COLLECTION_ID,
        'wf-existing',
        expect.objectContaining({
          isArchived: false,
          isDraft: false,
          fieldData: expect.objectContaining({
            'firebase-id': 'class-abc',
            'instructor-name': 'Jane Doe',
            'category-name': 'Ceramics',
            'spots-remaining': 7,
          }),
        })
      );

      // Slug must not be sent on update — Webflow rejects with 400 when
      // a slug collides (it auto-suffixes on create but not on update).
      const sentFieldData = mockClient.collections.items.updateItem.mock
        .calls[0][2].fieldData;
      expect(sentFieldData).not.toHaveProperty('slug');
    });

    it('publishes the item after sync when publish is true', async () => {
      mockClient.collections.items.listItems.mockResolvedValue({ items: [] });
      mockClient.collections.items.createItem.mockResolvedValue({
        id: 'wf-publish-me',
      });
      mockClient.collections.items.publishItem.mockResolvedValue({});

      await service.syncClass({
        classEntity: mockClass,
        publish: true,
        isDev: false,
      });

      expect(mockClient.collections.items.publishItem).toHaveBeenCalledWith(
        COLLECTION_ID,
        { itemIds: ['wf-publish-me'] }
      );
    });

    it('does not publish the item when publish is false', async () => {
      mockClient.collections.items.listItems.mockResolvedValue({ items: [] });
      mockClient.collections.items.createItem.mockResolvedValue({
        id: 'wf-no-publish',
      });

      await service.syncClass({
        classEntity: mockClass,
        publish: false,
        isDev: false,
      });

      expect(
        mockClient.collections.items.publishItem
      ).not.toHaveBeenCalled();
    });

    it('defaults publish to false and isDev to false', async () => {
      mockClient.collections.items.listItems.mockResolvedValue({ items: [] });
      mockClient.collections.items.createItem.mockResolvedValue({
        id: 'wf-defaults',
      });

      await service.syncClass({ classEntity: mockClass });

      expect(
        mockClient.collections.items.publishItem
      ).not.toHaveBeenCalled();
      // The field data should have isDev = false
      const createCall = mockClient.collections.items.createItem.mock.calls[0];
      expect(createCall[1].fieldData['is-dev-environment']).toBe(false);
    });

    it('passes instructorBio and instructorImage through to field data', async () => {
      mockClient.collections.items.listItems.mockResolvedValue({ items: [] });
      mockClient.collections.items.createItem.mockResolvedValue({
        id: 'wf-enriched',
      });

      await service.syncClass({
        classEntity: mockClass,
        instructorName: 'Jane',
        instructorBio: 'Expert potter',
        instructorImage: 'https://example.com/jane.jpg',
      });

      const createCall = mockClient.collections.items.createItem.mock.calls[0];
      expect(createCall[1].fieldData['instructor-bio']).toBe('Expert potter');
      expect(createCall[1].fieldData['instructor-image']).toEqual({
        url: 'https://example.com/jane.jpg',
        alt: 'Jane profile photo',
      });
    });

    it('uses existingWebflowItemId fast path and skips listItems scan', async () => {
      mockClient.collections.items.getItem.mockResolvedValue({
        id: 'wf-known',
        fieldData: { 'firebase-id': 'class-abc' },
      });
      mockClient.collections.items.updateItem.mockResolvedValue({
        fieldData: { slug: 'pottery-101' },
      });

      const result = await service.syncClass({
        classEntity: mockClass,
        existingWebflowItemId: 'wf-known',
        registrationCount: 4,
      });

      expect(result).toEqual({
        success: true,
        webflowItemId: 'wf-known',
        webflowSlug: 'pottery-101',
        isNew: false,
      });
      expect(mockClient.collections.items.getItem).toHaveBeenCalledWith(
        COLLECTION_ID,
        'wf-known'
      );
      // No collection scan needed when we have the ID.
      expect(mockClient.collections.items.listItems).not.toHaveBeenCalled();
      expect(mockClient.collections.items.updateItem).toHaveBeenCalledWith(
        COLLECTION_ID,
        'wf-known',
        expect.any(Object)
      );
    });

    /**
     * FAILING (bug B): a transient failure must not be read as "absent".
     *
     * `getItemById` and `findByFirebaseId` both `return null` inside a bare
     * `catch`, so a 500, a 429 or a socket timeout is indistinguishable from a
     * genuinely deleted item — and `syncClass` routes `null` to `createItem`.
     * One flaky request during a burst therefore mints a permanent duplicate
     * CMS item, which no later sync will ever reconcile.
     *
     * Only a confirmed 404 is safe to create on. Anything else is "I could not
     * tell", and the correct response to that is to abort and let the next
     * write retry.
     */
    it('does not create a duplicate when the item lookup fails transiently', async () => {
      const transient = Object.assign(new Error('Internal Server Error'), {
        statusCode: 500,
      });
      mockClient.collections.items.getItem.mockRejectedValue(transient);
      mockClient.collections.items.listItems.mockRejectedValue(transient);
      mockClient.collections.items.createItem.mockResolvedValue({
        id: 'wf-duplicate',
      });

      await expect(
        service.syncClass({
          classEntity: mockClass,
          existingWebflowItemId: 'wf-known',
        })
      ).rejects.toThrow();

      expect(
        mockClient.collections.items.createItem,
        'A lookup that failed is not a lookup that found nothing. Creating ' +
          'here duplicates an item that almost certainly already exists.'
      ).not.toHaveBeenCalled();
    });

    it('falls back to listItems scan when known Webflow item is gone (404)', async () => {
      // getItem rejects with a real 404 — the item genuinely no longer exists,
      // which is the one case where recreating it is correct.
      mockClient.collections.items.getItem.mockRejectedValue(
        Object.assign(new Error('Not found'), { statusCode: 404 })
      );
      mockClient.collections.items.listItems.mockResolvedValue({ items: [] });
      mockClient.collections.items.createItem.mockResolvedValue({
        id: 'wf-recreated',
      });

      const result = await service.syncClass({
        classEntity: mockClass,
        existingWebflowItemId: 'wf-deleted',
      });

      expect(result.isNew).toBe(true);
      expect(result.webflowItemId).toBe('wf-recreated');
      expect(mockClient.collections.items.listItems).toHaveBeenCalled();
      expect(mockClient.collections.items.createItem).toHaveBeenCalled();
    });

    it('paginates findByFirebaseId past the first 100 items', async () => {
      const fillerItems = Array.from({ length: 100 }, (_, i) => ({
        id: `wf-other-${i}`,
        fieldData: { 'firebase-id': `other-class-${i}` },
      }));
      // First page: 100 items, none matching → caller pages forward
      // Second page: contains the match
      mockClient.collections.items.listItems
        .mockResolvedValueOnce({ items: fillerItems })
        .mockResolvedValueOnce({
          items: [
            {
              id: 'wf-needle',
              fieldData: { 'firebase-id': 'class-abc' },
            },
          ],
        });
      mockClient.collections.items.updateItem.mockResolvedValue({});

      const result = await service.syncClass({ classEntity: mockClass });

      expect(result.isNew).toBe(false);
      expect(result.webflowItemId).toBe('wf-needle');
      expect(mockClient.collections.items.listItems).toHaveBeenCalledTimes(2);
      expect(mockClient.collections.items.listItems).toHaveBeenNthCalledWith(
        2,
        COLLECTION_ID,
        { limit: 100, offset: 100 }
      );
    });
  });

  describe('createItem', () => {
    it('throws when Webflow API returns no ID', async () => {
      mockClient.collections.items.listItems.mockResolvedValue({ items: [] });
      mockClient.collections.items.createItem.mockResolvedValue({});

      await expect(
        service.syncClass({ classEntity: mockClass })
      ).rejects.toThrow('Webflow API did not return an item ID after creation');
    });
  });

  describe('removeClass', () => {
    it('deletes existing Webflow item and returns true', async () => {
      mockClient.collections.items.listItems.mockResolvedValue({
        items: [
          {
            id: 'wf-to-delete',
            fieldData: { 'firebase-id': 'class-abc' },
          },
        ],
      });
      mockClient.collections.items.deleteItem.mockResolvedValue({});

      const result = await service.removeClass('class-abc');

      expect(result).toBe(true);
      expect(mockClient.collections.items.deleteItem).toHaveBeenCalledWith(
        COLLECTION_ID,
        'wf-to-delete'
      );
    });

    it('defaults to staged delete (deleteItem, not deleteItemLive)', async () => {
      mockClient.collections.items.listItems.mockResolvedValue({
        items: [{ id: 'wf-staged', fieldData: { 'firebase-id': 'class-abc' } }],
      });
      mockClient.collections.items.deleteItem.mockResolvedValue({});

      await service.removeClass('class-abc');

      expect(mockClient.collections.items.deleteItem).toHaveBeenCalledTimes(1);
      expect(
        mockClient.collections.items.deleteItemLive
      ).not.toHaveBeenCalled();
    });

    it('uses deleteItemLive when publish=true to auto-publish removal', async () => {
      mockClient.collections.items.listItems.mockResolvedValue({
        items: [{ id: 'wf-live', fieldData: { 'firebase-id': 'class-abc' } }],
      });
      mockClient.collections.items.deleteItemLive.mockResolvedValue({});

      const result = await service.removeClass('class-abc', true);

      expect(result).toBe(true);
      expect(mockClient.collections.items.deleteItemLive).toHaveBeenCalledWith(
        COLLECTION_ID,
        'wf-live'
      );
      expect(mockClient.collections.items.deleteItem).not.toHaveBeenCalled();
    });

    it('uses deleteItem when publish=false', async () => {
      mockClient.collections.items.listItems.mockResolvedValue({
        items: [{ id: 'wf-staged', fieldData: { 'firebase-id': 'class-abc' } }],
      });
      mockClient.collections.items.deleteItem.mockResolvedValue({});

      await service.removeClass('class-abc', false);

      expect(mockClient.collections.items.deleteItem).toHaveBeenCalledWith(
        COLLECTION_ID,
        'wf-staged'
      );
      expect(
        mockClient.collections.items.deleteItemLive
      ).not.toHaveBeenCalled();
    });

    it('returns false when class not found in Webflow', async () => {
      mockClient.collections.items.listItems.mockResolvedValue({ items: [] });

      const result = await service.removeClass('class-nonexistent');

      expect(result).toBe(false);
      expect(
        mockClient.collections.items.deleteItem
      ).not.toHaveBeenCalled();
    });

    it('does not call any delete when publish=true and item not found', async () => {
      mockClient.collections.items.listItems.mockResolvedValue({ items: [] });

      const result = await service.removeClass('class-missing', true);

      expect(result).toBe(false);
      expect(mockClient.collections.items.deleteItem).not.toHaveBeenCalled();
      expect(
        mockClient.collections.items.deleteItemLive
      ).not.toHaveBeenCalled();
    });
  });

  describe('publishItem', () => {
    it('publishes item to Webflow live site', async () => {
      mockClient.collections.items.publishItem.mockResolvedValue({});

      await service.publishItem('wf-item-789');

      expect(mockClient.collections.items.publishItem).toHaveBeenCalledWith(
        COLLECTION_ID,
        { itemIds: ['wf-item-789'] }
      );
    });
  });

  describe('findByFirebaseId (via syncClass/removeClass)', () => {
    it('returns null when listItems response has no items', async () => {
      mockClient.collections.items.listItems.mockResolvedValue({});

      const result = await service.removeClass('class-abc');
      expect(result).toBe(false);
    });

    it('propagates a scan failure instead of reporting "not found"', async () => {
      mockClient.collections.items.listItems.mockRejectedValue(
        new Error('Network error')
      );

      // Previously this returned false, i.e. "no such item" — indistinguishable
      // from a genuine absence. On the sync path that same conflation is what
      // routes a transient failure into createItem and duplicates the item.
      await expect(service.removeClass('class-abc')).rejects.toThrow(
        'Network error'
      );
    });

    it('returns null when matching item has no id', async () => {
      mockClient.collections.items.listItems.mockResolvedValue({
        items: [
          {
            // no id field
            fieldData: { 'firebase-id': 'class-abc' },
          },
        ],
      });

      // Should treat it as not found, so syncClass creates a new item
      mockClient.collections.items.createItem.mockResolvedValue({
        id: 'wf-new',
      });

      const result = await service.syncClass({ classEntity: mockClass });
      expect(result.isNew).toBe(true);
    });
  });

  describe('listLiveItemIdsByFirebaseId', () => {
    it('maps firebase-id to Webflow item id for live items', async () => {
      mockClient.collections.items.listItemsLive.mockResolvedValue({
        items: [
          { id: 'wf-1', fieldData: { 'firebase-id': 'class-1' } },
          { id: 'wf-2', fieldData: { 'firebase-id': 'class-2' } },
        ],
      });

      const result = await service.listLiveItemIdsByFirebaseId();

      expect(result.get('class-1')).toBe('wf-1');
      expect(result.get('class-2')).toBe('wf-2');
      expect(result.size).toBe(2);
      expect(mockClient.collections.items.listItemsLive).toHaveBeenCalledWith(
        COLLECTION_ID,
        { limit: 100, offset: 0 }
      );
    });

    it('skips items missing an id or firebase-id', async () => {
      mockClient.collections.items.listItemsLive.mockResolvedValue({
        items: [
          { id: 'wf-1', fieldData: { 'firebase-id': 'class-1' } },
          { fieldData: { 'firebase-id': 'class-orphan' } }, // no id
          { id: 'wf-3', fieldData: {} }, // no firebase-id
        ],
      });

      const result = await service.listLiveItemIdsByFirebaseId();

      expect(result.size).toBe(1);
      expect(result.get('class-1')).toBe('wf-1');
    });

    it('paginates until a short page is returned', async () => {
      const fullPage = Array.from({ length: 100 }, (_, i) => ({
        id: `wf-${i}`,
        fieldData: { 'firebase-id': `class-${i}` },
      }));
      mockClient.collections.items.listItemsLive
        .mockResolvedValueOnce({ items: fullPage })
        .mockResolvedValueOnce({
          items: [{ id: 'wf-last', fieldData: { 'firebase-id': 'class-last' } }],
        });

      const result = await service.listLiveItemIdsByFirebaseId();

      expect(result.size).toBe(101);
      expect(result.get('class-last')).toBe('wf-last');
      expect(mockClient.collections.items.listItemsLive).toHaveBeenCalledTimes(
        2
      );
      expect(
        mockClient.collections.items.listItemsLive
      ).toHaveBeenLastCalledWith(COLLECTION_ID, { limit: 100, offset: 100 });
    });

    it('returns an empty map when nothing is live', async () => {
      mockClient.collections.items.listItemsLive.mockResolvedValue({});

      const result = await service.listLiveItemIdsByFirebaseId();

      expect(result.size).toBe(0);
    });
  });

  describe('restoreItems', () => {
    it('clears the draft flag, then publishes the items', async () => {
      const calls: string[] = [];
      mockClient.collections.items.updateItems.mockImplementation(async () => {
        calls.push('update');
      });
      mockClient.collections.items.publishItem.mockImplementation(async () => {
        calls.push('publish');
      });

      await service.restoreItems(['wf-1', 'wf-2']);

      expect(mockClient.collections.items.updateItems).toHaveBeenCalledWith(
        COLLECTION_ID,
        {
          items: [
            { id: 'wf-1', isDraft: false, isArchived: false },
            { id: 'wf-2', isDraft: false, isArchived: false },
          ],
        }
      );
      expect(mockClient.collections.items.publishItem).toHaveBeenCalledWith(
        COLLECTION_ID,
        { itemIds: ['wf-1', 'wf-2'] }
      );
      // Webflow refuses to publish a draft, so the update must land first.
      expect(calls).toEqual(['update', 'publish']);
    });

    it('never sends field data, so the page keeps its last synced content', async () => {
      await service.restoreItems(['wf-1']);

      const [, request] = mockClient.collections.items.updateItems.mock.calls[0];
      expect(request.items[0]).not.toHaveProperty('fieldData');
    });

    it('does not call the API for an empty list', async () => {
      await service.restoreItems([]);

      expect(mockClient.collections.items.updateItems).not.toHaveBeenCalled();
      expect(mockClient.collections.items.publishItem).not.toHaveBeenCalled();
    });

    it('batches requests at the Webflow 100-item cap', async () => {
      const ids = Array.from({ length: 150 }, (_, i) => `wf-${i}`);

      await service.restoreItems(ids);

      expect(mockClient.collections.items.updateItems).toHaveBeenCalledTimes(2);
      expect(mockClient.collections.items.publishItem).toHaveBeenCalledTimes(2);
      const [, second] = mockClient.collections.items.publishItem.mock.calls[1];
      expect(second.itemIds).toHaveLength(50);
      expect(second.itemIds[49]).toBe('wf-149');
    });
  });
});
