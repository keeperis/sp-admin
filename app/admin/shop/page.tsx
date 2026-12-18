'use client';
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Container,
  Group,
  Image,
  Loader,
  Modal,
  NumberInput,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Tabs,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  IconArrowUpRight,
  IconEdit,
  IconPackage,
  IconPlus,
  IconRefresh,
  IconSearch,
} from '@tabler/icons-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { shopRequest, shopSlug } from '@/lib/shop/client';
import type {
  ShopCategory,
  ShopCollection,
  ShopContent,
  ShopProduct,
  ShopSnapshot,
} from '@/lib/shop/contract';
import { shopPreviewStartUrl } from '@/lib/shop/preview-config';
import { productChanges } from '@/lib/shop/product-changes';
import { filterShopProducts, type ProductStatusFilter } from '@/lib/shop/product-filter';
import { CategoryDeletion } from './CategoryDeletion';
import { CollectionDeletion } from './CollectionDeletion';
import { CollectionEditor } from './CollectionEditor';
import { CollectionsPanel } from './CollectionsPanel';
import { CommerceEditor } from './CommerceEditor';
import { ContentEditor } from './ContentEditor';
import { DpdIntegration } from './DpdIntegration';
import { ImagesEditor } from './ImagesEditor';
import { OrdersPanel } from './OrdersPanel';
import { ProductEditor } from './ProductEditor';
import styles from './ProductList.module.css';
import { ProductQuickEdit, type ProductQuickEditChanges } from './ProductQuickEdit';
import { RestockWaitlist } from './RestockWaitlist';
import { ShopAccessPanel } from './ShopAccessPanel';
import { ShopStatistics } from './ShopStatistics';

const storefrontPreview = shopPreviewStartUrl();
const statusLabels = { draft: 'Juodraštis', published: 'Paskelbtas', archived: 'Archyvuotas' };
const prices = new Intl.NumberFormat('lt-LT', { style: 'currency', currency: 'EUR' });

export default function ShopAdmin() {
  return (
    <Suspense fallback={<Loader />}>
      <ShopAdminContent />
    </Suspense>
  );
}

function ShopAdminContent() {
  const searchParams = useSearchParams();
  const queryTab = searchParams.get('tab') || 'orders';
  const requestedTab = ['products', 'content', 'orders', 'waitlist'].includes(queryTab)
    ? queryTab
    : 'settings';
  const [settingsTab, setSettingsTab] = useState<string | null>(
    ['categories', 'collections', 'commerce', 'dpd'].includes(queryTab) ? queryTab : 'categories',
  );
  const [statisticsVersion, setStatisticsVersion] = useState(0);
  const [pendingOrdersOpen, setPendingOrdersOpen] = useState(0);
  const tabList = useRef<HTMLDivElement>(null);
  function openFilteredTab(tab: 'products' | 'orders') {
    setActiveTab(tab);
    requestAnimationFrame(() => {
      const active = tabList.current?.querySelector<HTMLElement>(
        '[role="tab"][aria-selected="true"]',
      );
      active?.focus({ preventScroll: true });
      active?.scrollIntoView({ block: 'start', inline: 'nearest' });
    });
  }
  const refreshStatistics = useCallback(() => setStatisticsVersion((value) => value + 1), []);
  const [snapshot, setSnapshot] = useState<ShopSnapshot | null>(null);
  const applySnapshot = useCallback((latest: ShopSnapshot) => {
    setSnapshot((current) => (!current || latest.revision >= current.revision ? latest : current));
  }, []);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<ProductStatusFilter>('active');
  const [product, setProduct] = useState<ShopProduct | null>(null);
  const [category, setCategory] = useState<ShopCategory | null>(null);
  const [collection, setCollection] = useState<ShopCollection | null>(null);
  const [dirty, setDirty] = useState(false);
  const [contentDirty, setContentDirty] = useState(false);
  const [contentKey, setContentKey] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [activeTab, setActiveTab] = useState<string | null>(requestedTab);
  const [quickDirtyIds, setQuickDirtyIds] = useState<Set<string>>(new Set());
  const mutationLock = useRef(false);
  const quickDirty = quickDirtyIds.size > 0;
  const quickDirtyChanged = useCallback((id: string, changed: boolean) => {
    setQuickDirtyIds((current) => {
      if (current.has(id) === changed) return current;
      const next = new Set(current);
      if (changed) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      applySnapshot(await shopRequest('state'));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [applySnapshot]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    setActiveTab(requestedTab);
    if (['categories', 'collections', 'commerce', 'dpd'].includes(queryTab))
      setSettingsTab(queryTab);
  }, [requestedTab, queryTab]);
  useEffect(() => {
    if (!dirty && !contentDirty && !quickDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty, contentDirty, quickDirty]);

  async function commit(
    path: string,
    value: unknown,
    method = 'PUT',
    baseStock?: number,
    keepLockOnFailure = false,
  ) {
    if (!snapshot || mutationLock.current) return false;
    mutationLock.current = true;
    let saved = false;
    setBusy(true);
    setError('');
    try {
      const updated = await shopRequest(path, method, {
        revision: snapshot.revision,
        data: value,
        ...(baseStock === undefined ? {} : { baseStock }),
      });
      applySnapshot(updated);
      setDirty(false);
      saved = true;
      notifications.show({
        title: 'Išsaugota',
        message: 'Parduotuvės duomenys atnaujinti.',
        color: 'teal',
      });
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      if (saved || !keepLockOnFailure) {
        mutationLock.current = false;
        setBusy(false);
      }
    }
  }
  async function deleteCategory(replacementCategoryId?: string) {
    if (!snapshot || !category?.id || mutationLock.current) return false;
    mutationLock.current = true;
    setBusy(true);
    setError('');
    try {
      const updated = await shopRequest(`categories/${category.id}`, 'DELETE', {
        revision: snapshot.revision,
        confirmDeletion: true,
        ...(replacementCategoryId ? { replacementCategoryId } : {}),
      });
      applySnapshot(updated);
      setCategory(null);
      setDirty(false);
      notifications.show({
        title: 'Kategorija ištrinta',
        message: replacementCategoryId
          ? 'Produktai perkelti į pasirinktą kategoriją.'
          : 'Kategorija pašalinta iš parduotuvės.',
        color: 'teal',
      });
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  }
  async function deleteCollection() {
    if (!snapshot || !collection?.id || mutationLock.current) return false;
    mutationLock.current = true;
    setBusy(true);
    setError('');
    try {
      applySnapshot(
        await shopRequest(`collections/${collection.id}`, 'DELETE', {
          revision: snapshot.revision,
          confirmDeletion: true,
        }),
      );
      setCollection(null);
      setDirty(false);
      notifications.show({
        title: 'Kolekcija ištrinta',
        message: 'Produktai išsaugoti. Pašalintas tik jų priskyrimas šiai kolekcijai.',
        color: 'teal',
      });
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  }
  async function saveQuickProduct(initial: ShopProduct, changes: ProductQuickEditChanges) {
    if (!snapshot || mutationLock.current) return false;
    const saved = await commit(`products/${initial.id}`, changes, 'PATCH', initial.stock, true);
    if (!saved) {
      try {
        // Refresh concurrent inventory without discarding this row's local draft.
        applySnapshot(await shopRequest('state'));
      } catch {
        // Keep the save error and draft; the existing refresh action remains available.
      } finally {
        mutationLock.current = false;
        setBusy(false);
      }
    }
    return saved;
  }
  function closeEditor() {
    if (busy || uploading) return;
    if (dirty && !window.confirm('Atmesti neišsaugotus pakeitimus?')) return;
    setProduct(null);
    setCategory(null);
    setCollection(null);
    setDirty(false);
    setError('');
  }
  async function refreshOrderStock() {
    try {
      applySnapshot(await shopRequest('state'));
    } catch {
      notifications.show({
        color: 'yellow',
        title: 'Užsakymas sukurtas',
        message: 'Nepavyko įkelti naujų prekių likučių. Atnaujink parduotuvės duomenis.',
      });
    }
  }
  async function refresh() {
    if (mutationLock.current || uploading) return;
    if (
      (dirty || contentDirty || quickDirty) &&
      !window.confirm('Atmesti neišsaugotus pakeitimus ir įkelti naujausius duomenis?')
    )
      return;
    setProduct(null);
    setCategory(null);
    setCollection(null);
    setDirty(false);
    setContentDirty(false);
    setQuickDirtyIds(new Set());
    setContentKey((k) => k + 1);
    await load();
    refreshStatistics();
  }
  function newProduct() {
    if (mutationLock.current || loading || quickDirty) return;
    setError('');
    setDirty(false);
    setProduct({
      id: '',
      name: '',
      slug: '',
      kind: '',
      secondaryAttribute: '',
      category: snapshot?.data.categories.find((c) => c.active)?.id || '',
      collectionIds: [],
      price: 0,
      stock: 1,
      images: [],
      color: '',
      colorHex: '#d6cbb7',
      size: '',
      material: '',
      description: '',
      ritual: '',
      care: '',
      delivery: '',
      badge: '',
      status: 'draft',
      featured: false,
      order: Math.min(
        99999,
        Math.max(-1, ...(snapshot?.data.products.map((p) => p.order) || [])) + 1,
      ),
    });
  }
  if (loading && !snapshot)
    return (
      <Container size="xl" py="xl">
        <Group>
          <Loader size="sm" />
          <Text>Kraunami parduotuvės duomenys…</Text>
        </Group>
      </Container>
    );
  if (!snapshot)
    return (
      <Container size="xl">
        <Alert color="red" title="Parduotuvė nepasiekiama">
          {error}
          <Button display="block" mt="md" onClick={load}>
            Bandyti dar kartą
          </Button>
        </Alert>
      </Container>
    );
  const { data } = snapshot;
  const visible = filterShopProducts(data.products, { status, query });
  return (
    <Container size="xl" py="lg">
      <Stack gap="xl">
        <Group justify="space-between" align="flex-start">
          <div>
            <Text size="xs" tt="uppercase" c="dimmed" fw={700} style={{ letterSpacing: '.1em' }}>
              Soulpoetry
            </Text>
            <Title order={1} mt={5}>
              Parduotuvės valdymas
            </Title>
            <Text c="dimmed" size="sm" mt={8}>
              Užsakymai, prekės ir kasdieniai parduotuvės darbai.
            </Text>
          </div>
          <Group>
            <Button
              variant="default"
              leftSection={<IconRefresh size={16} />}
              onClick={refresh}
              loading={loading}
              disabled={busy || uploading}
            >
              Atnaujinti
            </Button>
            <Button
              component="a"
              href={storefrontPreview || undefined}
              disabled={!storefrontPreview}
              target="_blank"
              rel="noreferrer"
              variant="light"
              color="teal"
              rightSection={<IconArrowUpRight size={16} />}
            >
              Atidaryti parduotuvę
            </Button>
          </Group>
        </Group>
        <ShopStatistics
          version={`${snapshot.revision}:${statisticsVersion}`}
          productFilterDisabled={quickDirty || busy || loading}
          onOutOfStock={() => {
            setQuery('');
            setStatus('out-of-stock');
            openFilteredTab('products');
          }}
          onPendingOrders={() => {
            setPendingOrdersOpen((value) => value + 1);
            openFilteredTab('orders');
          }}
        />
        <ShopAccessPanel />
        {error && !product && !category && !collection && (
          <Alert color="red" title="Pakeitimai neišsaugoti">
            {error}
          </Alert>
        )}
        {!snapshot.revision && (
          <Alert color="teal" title="Paruošk pirmą kolekciją">
            Gali pradėti nuo tuščios parduotuvės arba įkelti sukurtus keturis prototipo dirbinius.
            <Button
              mt="md"
              display="block"
              color="teal"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  applySnapshot(await shopRequest('bootstrap', 'POST', {}));
                  setContentKey((k) => k + 1);
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Įkelti prototipo kolekciją
            </Button>
          </Alert>
        )}
        <Tabs value={activeTab} onChange={setActiveTab} keepMounted>
          <Tabs.List mb="lg" ref={tabList}>
            <Tabs.Tab value="orders">Užsakymai</Tabs.Tab>
            <Tabs.Tab value="products" leftSection={<IconPackage size={17} />}>
              Produktai
            </Tabs.Tab>
            <Tabs.Tab value="waitlist">Laukiantieji</Tabs.Tab>
            <Tabs.Tab value="content">Svetainės turinys {contentDirty ? '•' : ''}</Tabs.Tab>
            <Tabs.Tab value="settings">Nustatymai</Tabs.Tab>
          </Tabs.List>

          <Tabs.Panel value="orders">
            <OrdersPanel
              key={pendingOrdersOpen}
              initiallyPending={pendingOrdersOpen > 0}
              onChanged={refreshStatistics}
              products={data.products}
              onStockChanged={refreshOrderStock}
            />
          </Tabs.Panel>

          <Tabs.Panel value="products">
            <Stack gap="lg">
              <div className={styles.toolbar}>
                <div className={styles.filters}>
                  <TextInput
                    aria-label="Ieškoti produktų"
                    placeholder="Ieškoti produkto…"
                    value={query}
                    disabled={quickDirty || busy || loading}
                    onChange={(e) => setQuery(e.target.value)}
                    leftSection={<IconSearch size={16} />}
                  />
                  <Select
                    aria-label="Produkto būsena"
                    value={status}
                    disabled={quickDirty || busy || loading}
                    onChange={(value) => setStatus((value as ProductStatusFilter) || 'active')}
                    allowDeselect={false}
                    data={[
                      { value: 'active', label: 'Paskelbti ir juodraščiai' },
                      { value: 'out-of-stock', label: 'Paskelbtos prekės be likučio' },
                      ...Object.entries(statusLabels).map(([value, label]) => ({ value, label })),
                    ]}
                  />
                </div>
                <Button
                  color="teal"
                  leftSection={<IconPlus size={16} />}
                  onClick={newProduct}
                  disabled={!data.categories.length || busy || loading || quickDirty}
                >
                  Naujas produktas
                </Button>
              </div>
              {!data.categories.length && (
                <Alert color="blue">
                  Pirmiausia pridėk bent vieną kategoriją skiltyje „Kategorijos“.
                </Alert>
              )}
              <Text size="sm" c="dimmed">
                Produktai rikiuojami pagal eiliškumą parduotuvėje: mažesnis skaičius rodomas
                aukščiau. Likutį ir eiliškumą galite keisti čia pat.
              </Text>
              {quickDirty && (
                <Text size="sm" c="dimmed" role="status">
                  Prieš filtruodami sąrašą ar atverdami produkto redagavimą, išsaugokite arba
                  atšaukite eilutės pakeitimus.
                </Text>
              )}
              <div className={styles.products}>
                <ul className={styles.productList} aria-label="Produktai">
                  {visible.map((p) => (
                    <li key={p.id}>
                      <article className={styles.productCard} aria-label={p.name}>
                        <div className={styles.productSummary}>
                          <div className={styles.productIdentity}>
                            <Image
                              src={p.images[0]?.url}
                              alt={p.images[0]?.alt || p.name}
                              w={72}
                              h={72}
                              className={styles.productImage}
                              radius="sm"
                              fallbackSrc="/favicon.png"
                            />
                            <div className={styles.productName}>
                              <Text component="h2" size="sm" fw={600}>
                                {p.name}
                              </Text>
                              <Text size="xs" c="dimmed" className={styles.productSlug}>
                                /{p.slug}
                              </Text>
                            </div>
                          </div>
                          <dl className={styles.productFacts}>
                            <div>
                              <dt>Kategorija</dt>
                              <dd>{data.categories.find((c) => c.id === p.category)?.label}</dd>
                            </div>
                            <div>
                              <dt>Kaina</dt>
                              <dd>{prices.format(p.price)}</dd>
                            </div>
                            <div>
                              <dt>Būsena</dt>
                              <dd>
                                <Badge
                                  variant="light"
                                  color={
                                    p.status === 'published'
                                      ? 'teal'
                                      : p.status === 'draft'
                                        ? 'yellow'
                                        : 'gray'
                                  }
                                >
                                  {statusLabels[p.status]}
                                </Badge>
                              </dd>
                            </div>
                          </dl>
                        </div>
                        <div className={styles.productTools}>
                          <ProductQuickEdit
                            key={`${p.id}-${contentKey}`}
                            product={p}
                            disabled={busy || loading}
                            onSave={saveQuickProduct}
                            onDirtyChange={quickDirtyChanged}
                          />
                          <div className={styles.productActions}>
                            <Button
                              variant="light"
                              color="teal"
                              className={styles.editButton}
                              disabled={busy || loading || quickDirty}
                              leftSection={<IconEdit size={14} />}
                              onClick={() => {
                                setProduct(structuredClone(p));
                                setDirty(false);
                                setError('');
                              }}
                            >
                              Redaguoti
                            </Button>
                            {p.status === 'published' && (
                              <ActionIcon
                                component="a"
                                href={
                                  shopPreviewStartUrl(`/dirbiniai/${encodeURIComponent(p.slug)}`) ||
                                  undefined
                                }
                                disabled={!storefrontPreview}
                                target="_blank"
                                rel="noreferrer"
                                variant="subtle"
                                size={40}
                                aria-label={`Peržiūrėti ${p.name}`}
                              >
                                <IconArrowUpRight size={16} />
                              </ActionIcon>
                            )}
                          </div>
                        </div>
                      </article>
                    </li>
                  ))}
                </ul>
              </div>
              {!visible.length && (
                <Paper withBorder p="xl" ta="center">
                  <Text c="dimmed">Produktų nerasta. Pridėk naują arba pakeisk filtrus.</Text>
                </Paper>
              )}
            </Stack>
          </Tabs.Panel>

          <Tabs.Panel value="waitlist">
            {activeTab === 'waitlist' && <RestockWaitlist version={contentKey} />}
          </Tabs.Panel>
          <Tabs.Panel value="content">
            <ContentEditor
              key={contentKey}
              data={data}
              save={(content: ShopContent) => commit('content', content)}
              dirtyChanged={setContentDirty}
            />
          </Tabs.Panel>
          <Tabs.Panel value="settings">
            <Tabs value={settingsTab} onChange={setSettingsTab} keepMounted>
              <Tabs.List mb="lg">
                <Tabs.Tab value="categories">Kategorijos</Tabs.Tab>
                <Tabs.Tab value="collections">Kolekcijos</Tabs.Tab>
                <Tabs.Tab value="commerce">Dokumentai ir mokėjimai</Tabs.Tab>
                <Tabs.Tab value="dpd">DPD siuntimas</Tabs.Tab>
              </Tabs.List>
              <Tabs.Panel value="categories">
                <Stack gap="lg">
                  <Group justify="space-between">
                    <Text c="dimmed" size="sm">
                      Tvarka čia nustato kategorijų tvarką parduotuvėje.
                    </Text>
                    <Button
                      color="teal"
                      leftSection={<IconPlus size={16} />}
                      disabled={busy || loading}
                      onClick={() => {
                        setCategory({
                          id: '',
                          slug: '',
                          label: '',
                          description: '',
                          active: true,
                          order: Math.min(
                            99999,
                            Math.max(-1, ...data.categories.map((c) => c.order)) + 1,
                          ),
                          image: null,
                        });
                        setDirty(false);
                        setError('');
                      }}
                    >
                      Nauja kategorija
                    </Button>
                  </Group>
                  <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
                    {[...data.categories]
                      .sort((a, b) => a.order - b.order)
                      .map((c) => (
                        <Paper withBorder p="lg" radius="md" key={c.id}>
                          <Stack gap="sm">
                            {c.image && (
                              <Image src={c.image.url} alt={c.image.alt} h={135} radius="sm" />
                            )}
                            <Group justify="space-between">
                              <Title order={3} size="h4">
                                {c.label}
                              </Title>
                              <Badge variant="light" color={c.active ? 'teal' : 'gray'}>
                                {c.active ? 'Rodoma' : 'Paslėpta'}
                              </Badge>
                            </Group>
                            <Text size="xs" c="dimmed">
                              /{c.slug} · eilė {c.order} ·{' '}
                              {data.products.filter((p) => p.category === c.id).length} produktų
                            </Text>
                            <Text size="sm" lineClamp={3}>
                              {c.description || 'Aprašymas dar neįrašytas.'}
                            </Text>
                            <Button
                              variant="default"
                              disabled={busy || loading}
                              leftSection={<IconEdit size={15} />}
                              onClick={() => {
                                setCategory(structuredClone(c));
                                setDirty(false);
                                setError('');
                              }}
                            >
                              Redaguoti kategoriją
                            </Button>
                          </Stack>
                        </Paper>
                      ))}
                  </SimpleGrid>
                </Stack>
              </Tabs.Panel>
              <Tabs.Panel value="collections">
                <CollectionsPanel
                  collections={data.collections ?? []}
                  products={data.products}
                  disabled={busy || loading || quickDirty}
                  onEdit={(value) => {
                    if (mutationLock.current || loading || quickDirty) return;
                    setCollection(value);
                    setDirty(false);
                    setError('');
                  }}
                />
              </Tabs.Panel>
              <Tabs.Panel value="commerce">
                <CommerceEditor />
              </Tabs.Panel>
              <Tabs.Panel value="dpd">
                {activeTab === 'settings' && settingsTab === 'dpd' && <DpdIntegration />}
              </Tabs.Panel>{' '}
            </Tabs>
          </Tabs.Panel>
        </Tabs>
        <Text size="xs" c="dimmed">
          {snapshot.updatedAt
            ? `Išsaugota ${new Date(snapshot.updatedAt).toLocaleString('lt-LT')} · versija ${snapshot.revision}`
            : 'Dar neišsaugota'}{' '}
          · Mokėjimų režimas ir būsena rodomi skiltyje „Dokumentai ir mokėjimai“.
        </Text>
      </Stack>
      <Modal
        opened={!!product}
        onClose={closeEditor}
        title={product?.id ? 'Redaguoti produktą' : 'Naujas produktas'}
        size="xl"
        closeOnClickOutside={false}
        closeOnEscape={!busy && !uploading}
      >
        {error && (
          <Alert color="red" mb="md" title="Nepavyko išsaugoti">
            {error}
          </Alert>
        )}
        {product && (
          <ProductEditor
            onBusy={setUploading}
            initial={product}
            categories={data.categories}
            collections={data.collections ?? []}
            cancel={closeEditor}
            onDirty={() => setDirty(true)}
            save={async (p) => {
              const ok = await commit(
                p.id ? `products/${p.id}` : 'products',
                p.id ? productChanges(product, p) : p,
                p.id ? 'PATCH' : 'POST',
                p.id ? product.stock : undefined,
              );
              if (ok) setProduct(null);
              return ok;
            }}
          />
        )}
      </Modal>
      <Modal
        opened={!!category}
        onClose={closeEditor}
        title={category?.id ? 'Redaguoti kategoriją' : 'Nauja kategorija'}
        size="lg"
        closeOnClickOutside={false}
      >
        {error && (
          <Alert color="red" mb="md">
            {error}
          </Alert>
        )}
        {category && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await commit(
                category.id ? `categories/${category.id}` : 'categories',
                category,
                category.id ? 'PUT' : 'POST',
              );
              if (ok) setCategory(null);
            }}
          >
            <Stack>
              <TextInput
                label="Kategorijos pavadinimas"
                required
                maxLength={80}
                value={category.label}
                onChange={(e) => {
                  const label = e.target.value;
                  setCategory((c) =>
                    c
                      ? {
                          ...c,
                          label,
                          ...(!c.id && c.slug === shopSlug(c.label)
                            ? { slug: shopSlug(label) }
                            : {}),
                        }
                      : null,
                  );
                  setDirty(true);
                }}
              />
              <TextInput
                label="Nuorodos pavadinimas"
                required
                maxLength={120}
                value={category.slug}
                onChange={(e) => {
                  setCategory({ ...category, slug: e.target.value });
                  setDirty(true);
                }}
              />
              <Textarea
                label="Kategorijos aprašymas"
                autosize
                minRows={3}
                maxLength={2000}
                value={category.description}
                onChange={(e) => {
                  setCategory({ ...category, description: e.target.value });
                  setDirty(true);
                }}
              />
              <NumberInput
                label="Eiliškumas"
                min={0}
                max={99999}
                allowDecimal={false}
                value={category.order}
                onChange={(v) => {
                  setCategory({ ...category, order: Number(v) || 0 });
                  setDirty(true);
                }}
              />
              <Switch
                label="Rodyti kategoriją parduotuvėje"
                checked={category.active}
                onChange={(e) => {
                  setCategory({ ...category, active: e.currentTarget.checked });
                  setDirty(true);
                }}
              />
              <ImagesEditor
                max={1}
                value={category.image ? [category.image] : []}
                onChange={(images) => {
                  setCategory({ ...category, image: images[0] || null });
                  setDirty(true);
                }}
                onBusy={setUploading}
              />
              <Group justify="space-between" mt="md">
                <Button variant="default" onClick={closeEditor} disabled={busy || uploading}>
                  Atšaukti
                </Button>
                <Button type="submit" color="teal" loading={busy} disabled={uploading}>
                  Išsaugoti kategoriją
                </Button>
              </Group>
            </Stack>
          </form>
        )}
        {category?.id && (
          <CategoryDeletion
            key={category.id}
            category={data.categories.find((item) => item.id === category.id) || category}
            categories={data.categories}
            products={data.products}
            busy={busy || uploading}
            onDelete={deleteCategory}
          />
        )}
      </Modal>
      <Modal
        opened={!!collection}
        onClose={closeEditor}
        title={collection?.id ? 'Redaguoti kolekciją' : 'Nauja kolekcija'}
        size="lg"
        closeOnClickOutside={false}
        closeOnEscape={!busy && !uploading}
        closeButtonProps={{ disabled: busy || uploading }}
      >
        {error && (
          <Alert color="red" mb="md" title="Pakeitimai neišsaugoti">
            {error}
          </Alert>
        )}
        {collection && (
          <CollectionEditor
            key={collection.id || 'new'}
            initial={collection}
            busy={busy}
            uploading={uploading}
            cancel={closeEditor}
            onDirty={() => setDirty(true)}
            onBusy={setUploading}
            save={async (value) => {
              const ok = await commit(
                value.id ? `collections/${value.id}` : 'collections',
                value,
                value.id ? 'PUT' : 'POST',
              );
              if (ok) setCollection(null);
              return ok;
            }}
          />
        )}
        {collection?.id && (
          <CollectionDeletion
            key={collection.id}
            collection={data.collections?.find((item) => item.id === collection.id) || collection}
            products={data.products}
            busy={busy || uploading}
            onDelete={deleteCollection}
          />
        )}
      </Modal>
    </Container>
  );
}
