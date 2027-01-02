'use client';

import { Alert, Button, Group, Modal, Stack, Text, TextInput } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useId, useRef, useState } from 'react';
import { useSWRConfig } from 'swr';
import {
  type ActualVisitDateChange,
  type AttendanceCorrection,
  attendanceCorrectionMessage,
  type ExtraVisitChange,
} from '@/lib/recurring/attendance-correction';
import { studioTime } from '@/lib/recurring/attendance-register';
import { automaticMakeupNotification } from '@/lib/recurring/automatic-makeup';
import { vilniusDate } from '@/lib/recurring/participants';
import { revalidateRecurringData } from '@/lib/recurring/revalidate';
import type { SiteKey } from '@/lib/site';
import type { AttendanceChange, SinglePaymentRequest, VisitDateRequest } from './AttendanceCell';
import { MoveVisitDialog, type MoveVisitRequest } from './MoveVisitDialog';

export function useAttendanceActions(site: SiteKey, afterChange?: () => Promise<void>) {
  const now = new Date();
  const today = vilniusDate(now);
  const localNow = `${today}T${studioTime(now.toISOString())}`;
  const { mutate: refresh } = useSWRConfig();
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  // Keep the previous success toast from covering the next visit menu on narrow screens.
  const visitNoticeId = `single-visit-${useId()}`;
  const dismissVisitNotice = () => notifications.hide(visitNoticeId);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [makeupWarning, setMakeupWarning] = useState<string | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<{
    groupId: string;
    change: AttendanceCorrection;
    name: string;
  } | null>(null);
  const [pendingPayment, setPendingPayment] = useState<
    (SinglePaymentRequest & { groupId: string }) | null
  >(null);
  const [pendingVisitDate, setPendingVisitDate] = useState<VisitDateRequest | null>(null);
  const [visitDate, setVisitDate] = useState('');
  const requestVisitDate = (request: VisitDateRequest) => {
    setVisitDate(request.initialDate || '');
    setSaveError(null);
    setPendingVisitDate(request);
  };

  const [pendingMove, setPendingMove] = useState<MoveVisitRequest | null>(null);
  const runSave = async (write: () => Promise<void>) => {
    if (saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    setSaveError(null);
    setMakeupWarning(null);
    try {
      await write();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Nepavyko išsaugoti pakeitimų.');
    } finally {
      // Re-read even on conflict. A second administrator may have just changed this booking.
      try {
        await Promise.all([revalidateRecurringData(refresh), afterChange?.()]);
      } catch {
        setSaveError(
          (previous) => previous || 'Nepavyko atnaujinti duomenų. Įkelkite puslapį iš naujo.',
        );
      } finally {
        saveLock.current = false;
        setSaving(false);
      }
    }
  };
  const recordAttendance = async (
    groupId: string,
    change:
      | AttendanceChange
      | AttendanceCorrection
      | ExtraVisitChange
      | ActualVisitDateChange
      | SinglePaymentRequest['change'],
  ) => {
    await runSave(async () => {
      const response = await fetch(
        `/api/admin/recurring/groups/${groupId}/attendance?${new URLSearchParams({ site })}`,
        {
          method: 'action' in change ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          body: JSON.stringify(change),
        },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Nepavyko išsaugoti lankymo.');
      const missingSeat =
        result.action === 'remove_extra' && result.displacedDate && !result.restoredDate;
      notifications.show({
        id: result.coverage === 'uncovered' ? visitNoticeId : undefined,
        color: missingSeat ? 'yellow' : 'green',
        title:
          result.action === 'mark_single_paid'
            ? 'Apmokėjimas pažymėtas'
            : 'action' in change && change.action !== 'add_extra'
              ? 'Apsilankymas pataisytas'
              : 'Lankymas išsaugotas',
        message:
          'action' in change
            ? attendanceCorrectionMessage(result)
            : result.coverage === 'uncovered'
              ? 'Pažymėta be abonemento. Apmokėjimas nesuregistruotas, abonemento likutis nekeistas.'
              : change.result === 'attended'
                ? 'Dalyvis atvyko.'
                : 'Dalyvis neatvyko.',
      });
      setPendingVisitDate(null);
      setPendingPayment(null);
      if ('action' in change) setPendingRemoval(null);
      const makeupNotice = automaticMakeupNotification(result.automaticMakeup);
      if (makeupNotice) {
        notifications.show(makeupNotice);
        if (makeupNotice.color === 'yellow') setMakeupWarning(makeupNotice.message);
      }
    });
  };
  const markPaid = async (subscriptionId: string) => {
    await runSave(async () => {
      const response = await fetch(
        `/api/admin/recurring/subscriptions/${subscriptionId}/mark-paid?${new URLSearchParams({ site })}`,
        {
          method: 'POST',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Nepavyko patvirtinti apmokėjimo.');
      notifications.show({
        color: 'green',
        title: 'Apmokėjimas pažymėtas',
        message:
          result.subscription.totalSessions === 1
            ? 'Apmokėtas vienas apsilankymas.'
            : 'Apmokėtas visas abonemento periodas. Lankymo žymos nepakeistos.',
      });
    });
  };
  // Capture the source group when opening a dialog. The participant calendar
  // can contain several groups, and the visible day can be an actual visit date.
  const cellActions = (groupId: string) => ({
    busy: saving,
    localNow,
    onOpen: dismissVisitNotice,
    onMarkPaid: markPaid,
    onRequestDate: requestVisitDate,
    onRecord: (change: AttendanceChange | ExtraVisitChange | ActualVisitDateChange) =>
      recordAttendance(groupId, change),
    onCorrect: (change: AttendanceCorrection, name: string) => {
      if (change.action === 'remove') {
        setSaveError(null);
        setPendingRemoval({ groupId, change, name });
      } else void recordAttendance(groupId, change);
    },
    onRequestPayment: (request: SinglePaymentRequest) => {
      setSaveError(null);
      setPendingPayment({ ...request, groupId });
    },
    onRequestMove: (request: MoveVisitRequest) => {
      setSaveError(null);
      setPendingMove(request);
    },
  });
  const alerts = (
    <>
      {saveError && (
        <Alert
          color="red"
          title="Veiksmo nepavyko užbaigti"
          withCloseButton
          onClose={() => setSaveError(null)}
        >
          {saveError}
        </Alert>
      )}
      {makeupWarning && (
        <Alert color="yellow" title="Lankymas išsaugotas – pakaitinis vizitas">
          {makeupWarning}
        </Alert>
      )}
    </>
  );
  const dialogs = (
    <>
      {pendingMove && (
        <MoveVisitDialog
          site={site}
          request={pendingMove}
          saving={saving}
          saveError={saveError}
          onClose={() => setPendingMove(null)}
          onSave={(write) =>
            runSave(async () => {
              await write();
              setPendingMove(null);
            })
          }
        />
      )}
      <Modal
        opened={Boolean(pendingVisitDate)}
        onClose={() => !saving && setPendingVisitDate(null)}
        title={pendingVisitDate?.kind === 'extra' ? 'Papildomas apsilankymas' : 'Atvyko kitu laiku'}
        closeOnClickOutside={!saving}
        closeOnEscape={!saving}
        withCloseButton={!saving}
      >
        {pendingVisitDate && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (visitDate) void pendingVisitDate.onSave(visitDate);
            }}
          >
            <Stack>
              <Text>
                {pendingVisitDate.name} · {pendingVisitDate.cellDate}
              </Text>
              <TextInput
                label="Apsilankymo data"
                description="Pasirinkite dieną, kurią dalyvis atvyko."
                type="date"
                required
                data-autofocus
                min={pendingVisitDate.period?.validFrom}
                max={
                  pendingVisitDate.period && pendingVisitDate.period.validUntil < today
                    ? pendingVisitDate.period.validUntil
                    : today
                }
                value={visitDate}
                onChange={(event) => setVisitDate(event.currentTarget.value)}
                disabled={saving}
              />
              {pendingVisitDate.kind === 'extra' && (
                <Text size="sm" c="dimmed">
                  {pendingVisitDate.period
                    ? 'Abonemento likutis sumažės vienu apsilankymu. Jei liko suplanuotų užsiėmimų, paskutinė rezervacija bus atlaisvinta.'
                    : 'Apsilankymas bus pridėtas be abonemento. Apmokėjimą galėsite pažymėti atskirai.'}
                </Text>
              )}
              {saveError && <Alert color="red">{saveError}</Alert>}
              <Group justify="flex-end">
                <Button
                  variant="default"
                  disabled={saving}
                  onClick={() => setPendingVisitDate(null)}
                >
                  Atšaukti
                </Button>
                <Button type="submit" disabled={!visitDate} loading={saving}>
                  Išsaugoti
                </Button>
              </Group>
            </Stack>
          </form>
        )}
      </Modal>
      <Modal
        opened={Boolean(pendingPayment)}
        onClose={() => !saving && setPendingPayment(null)}
        title="Vienkartinis apsilankymas"
        closeOnClickOutside={!saving}
        closeOnEscape={!saving}
        withCloseButton={!saving}
      >
        <Stack>
          <Text fw={500}>
            {pendingPayment?.name} · {pendingPayment?.visit}
          </Text>
          <Text size="sm">
            Patvirtinkite, kad už šį apsilankymą jau sumokėta. Pinigai nebus nuskaičiuoti, o
            abonemento likutis nesikeis. Patvirtinus šios žymos pašalinti negalėsite.
          </Text>
          {saveError && <Alert color="red">{saveError}</Alert>}
          <Group justify="flex-end">
            <Button variant="default" disabled={saving} onClick={() => setPendingPayment(null)}>
              Grįžti
            </Button>
            <Button
              color="green"
              loading={saving}
              onClick={() =>
                pendingPayment &&
                void recordAttendance(pendingPayment.groupId, pendingPayment.change)
              }
            >
              Patvirtinti apmokėjimą
            </Button>
          </Group>
        </Stack>
      </Modal>
      <Modal
        opened={Boolean(pendingRemoval)}
        onClose={() => !saving && setPendingRemoval(null)}
        title="Pašalinti apsilankymą?"
        closeOnClickOutside={!saving}
        closeOnEscape={!saving}
        withCloseButton={!saving}
      >
        <Stack>
          <Text>
            {pendingRemoval?.name} · {pendingRemoval?.change.date}
          </Text>
          <Text size="sm">
            Apsilankymas bus pašalintas iš lankymo lentelės ir vieta atlaisvinta. Abonemento likutis
            nesikeis. Veiksmas bus išsaugotas istorijoje.
          </Text>
          {saveError && <Alert color="red">{saveError}</Alert>}
          <Group justify="flex-end">
            <Button variant="default" disabled={saving} onClick={() => setPendingRemoval(null)}>
              Grįžti
            </Button>
            <Button
              color="red"
              loading={saving}
              onClick={() =>
                pendingRemoval &&
                void recordAttendance(pendingRemoval.groupId, pendingRemoval.change)
              }
            >
              Pašalinti apsilankymą
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
  return { cellActions, saving, runSave, saveError, setSaveError, alerts, dialogs };
}
