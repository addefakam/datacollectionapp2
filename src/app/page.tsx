'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useToast } from '@/hooks/use-toast';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import {
  LogOut,
  Wifi,
  WifiOff,
  RefreshCw,
  CloudOff,
} from 'lucide-react';
import { signOut } from 'next-auth/react';
import SurveyForm from '@/components/guesthouse/SurveyForm';
import DataList from '@/components/guesthouse/DataList';
import Dashboard from '@/components/guesthouse/Dashboard';
import LoginForm from '@/components/LoginForm';
import AdminPanel from '@/components/AdminPanel';
import MeetingManager from '@/components/guesthouse/MeetingManager';
import AttendanceDashboard from '@/components/guesthouse/AttendanceDashboard';
import CollectorAttendance from '@/components/guesthouse/CollectorAttendance';
import IndustrySurveyForm from '@/components/industry/IndustrySurveyForm';
import IndustryList from '@/components/industry/IndustryList';
import IndustryStats from '@/components/industry/IndustryStats';
import {
  IndustryQuestionnaireSection,
  IndustryStatsConditionSection,
} from '@/components/industry/IndustrySurveySettings';
import IndustryAttendance from '@/components/industry/IndustryAttendance';
import IndustryAttendanceDashboard from '@/components/industry/IndustryAttendanceDashboard';
import HealthSurveyForm from '@/components/health/HealthSurveyForm';
import HealthList from '@/components/health/HealthList';
import HealthStats from '@/components/health/HealthStats';
import EducationSurveyForm from '@/components/education/EducationSurveyForm';
import EducationList from '@/components/education/EducationList';
import EducationStats from '@/components/education/EducationStats';
import AgricultureSurveyForm from '@/components/agriculture/AgricultureSurveyForm';
import AgricultureList from '@/components/agriculture/AgricultureList';
import AgricultureStats from '@/components/agriculture/AgricultureStats';
import SmallEnterpriseSurveyForm from '@/components/smallenterprise/SmallEnterpriseSurveyForm';
import SmallEnterpriseList from '@/components/smallenterprise/SmallEnterpriseList';
import SmeTargetManager from '@/components/smallenterprise/SmeTargetManager';
import SmePerformanceDashboard from '@/components/smallenterprise/SmePerformanceDashboard';
import CampaignGoalForm from '@/components/charity/campaign/CampaignGoalForm';
import CampaignAchievementForm from '@/components/charity/campaign/CampaignAchievementForm';
import CampaignReport from '@/components/charity/campaign/CampaignReport';
import SettingsManager from '@/components/admin/SettingsManager';
import { SurveyQuestionsSection } from '@/components/admin/SectorSurveyQuestionsSection';
import SmeQuestionnaireManager from '@/components/smallenterprise/SmeQuestionnaireManager';
import AnalyticsDashboard from '@/components/admin/AnalyticsDashboard';
import { AppSidebar, MobileSidebar } from '@/components/admin/ManageSidebar';
import { NAV_GROUP_DEFS } from '@/lib/nav-tabs';
import { SettingsProvider } from '@/components/SettingsProvider';
import { useAuth } from '@/components/AuthProvider';
import { useOfflineSync } from '@/hooks/useOfflineSync';

export default function Home() {
  const { status } = useSession();
  const { isAdmin, userName, userId, allowedTabs } = useAuth();
  const [activeTab, setActiveTab] = useState('survey');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const { isOnline, pendingCount, isSyncing, syncPendingSurveys, saveOffline } = useOfflineSync();
  const { toast } = useToast();

  // Sidebar tab permissions granted by the admin. The session JWT carries the
  // grant for the instant first paint; /api/users/me refreshes it so permission
  // changes apply on the next app load without waiting for a new sign-in.
  const [liveTabs, setLiveTabs] = useState<string[] | null | undefined>(undefined);
  useEffect(() => {
    if (status !== 'authenticated') return;
    let cancelled = false;
    fetch('/api/users/me')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('unavailable'))))
      .then((d) => {
        if (cancelled) return;
        const raw = d.allowedTabs;
        if (typeof raw === 'string' && raw) {
          try {
            const parsed: unknown = JSON.parse(raw);
            setLiveTabs(Array.isArray(parsed) ? parsed.filter((t) => typeof t === 'string') : null);
          } catch {
            setLiveTabs(null);
          }
        } else {
          setLiveTabs(null);
        }
      })
      .catch(() => {
        // offline / unavailable — keep the session's grant
      });
    return () => {
      cancelled = true;
    };
  }, [status]);
  const effectiveTabs = liveTabs !== undefined ? liveTabs : allowedTabs ?? null;

  /** Whether the current user may see a tab — admins always; a granted user
   *  sees exactly their granted tabs; otherwise the default visibility. */
  const canView = useCallback(
    (tab: string) => {
      if (isAdmin) return true;
      if (effectiveTabs) return effectiveTabs.includes(tab);
      return true;
    },
    [isAdmin, effectiveTabs]
  );

  // Landing on (or being left on) a tab the user may not see — move to the
  // first allowed tab in sidebar order.
  useEffect(() => {
    if (status !== 'authenticated') return;
    if (canView(activeTab)) return;
    const fallback = NAV_GROUP_DEFS.flatMap((g) => g.items.map((i) => i.tab)).find(canView);
    if (fallback) setActiveTab(fallback);
  }, [canView, activeTab, status]);

  const handleSurveySubmit = () => {
    setRefreshTrigger((t) => t + 1);
  };

  /** Manual "Sync now" — always reports the outcome so a failing server is
   * never mistaken for "still offline" (the queue badge alone is ambiguous). */
  const runManualSync = useCallback(() => {
    syncPendingSurveys(true).then(({ synced, errors }) => {
      if (synced > 0 && errors === 0) {
        toast({
          title: 'Synced / Dhiheesse',
          description: `${synced} record${synced > 1 ? 's' : ''} saved to the database.`,
        });
      } else if (synced === 0 && errors > 0) {
        toast({
          title: 'Sync failed / Dhiheenyun hin milkoofne',
          description:
            `${errors} record${errors > 1 ? 's' : ''} could not reach the server. ` +
            'They are safe on this device and will keep retrying automatically.',
          variant: 'destructive',
        });
      } else if (synced > 0 && errors > 0) {
        toast({
          title: 'Partially synced',
          description: `${synced} synced, ${errors} still waiting — retrying automatically.`,
          variant: 'destructive',
        });
      }
      setRefreshTrigger((t) => t + 1);
    });
  }, [syncPendingSurveys, toast]);

  if (status === 'loading') {
    return (
      <div className="app-canvas flex min-h-[100dvh] items-center justify-center">
        <div className="text-center">
          <div className="mx-auto mb-3 h-10 w-10 animate-spin rounded-full border-4 border-teal-600 border-t-transparent" />
          <p className="text-sm text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return <LoginForm />;
  }

  return (
    <SettingsProvider>
      <div className="app-canvas flex min-h-[100dvh]">
      {/* Desktop (lg+): left sidebar with the full vertical management list */}
      <AppSidebar
        activeTab={activeTab}
        onSelect={setActiveTab}
        isAdmin={isAdmin}
        allowedTabs={effectiveTabs}
        userName={userName}
        isOnline={isOnline}
        pendingCount={pendingCount}
        isSyncing={isSyncing}
        onSync={runManualSync}
      />

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col">
      {/* Header — mobile/tablet only; desktop navigation lives in the left sidebar */}
      <header className="sticky top-0 z-50 shrink-0 border-b border-emerald-900/10 bg-white/85 shadow-sm backdrop-blur-xl safe-top lg:hidden">
        <div className="h-0.5 w-full bg-gradient-to-r from-emerald-600 via-teal-500 to-amber-400" />
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-2 px-3 py-2.5 sm:px-4 sm:py-3">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <MobileSidebar activeTab={activeTab} onSelect={setActiveTab} isAdmin={isAdmin} allowedTabs={effectiveTabs} />
            <img src="/icon.png" alt="Industry Survey" className="h-8 w-8 shrink-0 rounded-lg sm:h-10 sm:w-10 sm:rounded-xl" />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold leading-tight sm:text-lg">
                Qorannoo <span className="text-brand-gradient">Dhibayyuu</span>
              </h1>
              <p className="truncate text-[10px] text-muted-foreground sm:text-xs">
                {isAdmin ? 'Admin' : 'Data Collector'}: {userName}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {pendingCount > 0 && (
              isOnline ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="relative h-8 border-amber-400 px-2 text-amber-700 hover:bg-amber-50"
                  onClick={runManualSync}
                  disabled={isSyncing}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span className="ml-1 text-xs font-semibold">{pendingCount}</span>
                </Button>
              ) : (
                <span
                  title="Saved on device — will sync when online"
                  className="flex h-8 items-center gap-1 rounded-md border border-amber-400 bg-amber-50 px-2 text-xs font-semibold text-amber-700"
                >
                  <CloudOff className="h-3.5 w-3.5" />
                  {pendingCount}
                </span>
              )
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 sm:h-9 sm:w-9"
              onClick={() => signOut({ callbackUrl: '/' })}
              title="Logout"
            >
              <LogOut className="h-4 w-4 sm:h-5 sm:w-5" />
            </Button>
          </div>
        </div>
      </header>

      {/* Offline Banner */}
      {!isOnline && (
        <div className="flex shrink-0 items-center justify-center gap-1.5 bg-amber-500 px-3 py-1.5 text-center text-xs font-medium text-white sm:gap-2 sm:px-4 sm:py-2 sm:text-sm">
          <CloudOff className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
          <span className="truncate">Offline Mode / Offliin Jira</span>
          {pendingCount > 0 && (
            <span className="shrink-0 rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] sm:px-2 sm:text-xs">
              {pendingCount} pending
            </span>
          )}
        </div>
      )}

      {/* Syncing Banner */}
      {isOnline && isSyncing && (
        <div className="flex shrink-0 items-center justify-center gap-1.5 bg-teal-500 px-3 py-1 sm:px-4 sm:py-1.5 sm:text-sm">
          <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0 sm:h-4 sm:w-4" />
          <span className="text-xs font-medium text-white sm:text-sm">Syncing... / Dhiheenyaa jira...</span>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto w-full max-w-2xl flex-1 px-3 py-3 pb-20 sm:px-4 sm:py-4 sm:pb-24 lg:max-w-5xl xl:max-w-7xl">
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">

          {/* ============ Industry module ============ */}
          <TabsContent value="survey" className="mt-2 sm:mt-3">
            {canView('survey') ? (
              <IndustrySurveyForm
                onSubmit={handleSurveySubmit}
                surveyorName={userName || ''}
                surveyorId={userId || ''}
                isOnline={isOnline}
                onOfflineSave={(data) => saveOffline(data, 'industry')}
              />
            ) : null}
          </TabsContent>

          {/* Industry manage workspace: stats + survey questionnaire + stats
              attribution — records live in their own Records tab (admin) */}
          {canView('indManage') && (
            <TabsContent value="indManage" className="mt-2 sm:mt-3">
              <div className="space-y-4">
                <IndustryStats />
                <IndustryQuestionnaireSection />
                <IndustryStatsConditionSection />
              </div>
            </TabsContent>
          )}

          {canView('indData') && (
            <TabsContent value="indData" className="mt-2 sm:mt-3">
              <IndustryList refreshTrigger={refreshTrigger} />
            </TabsContent>
          )}

          {canView('indStats') && (
            <TabsContent value="indStats" className="mt-2 sm:mt-3">
              <IndustryStats />
            </TabsContent>
          )}

          {/* ============ Hotel module (legacy, under dropdown) ============ */}
          <TabsContent value="hotelSurvey" className="mt-2 sm:mt-3">
            {canView('hotelSurvey') ? (
              <SurveyForm
                onSubmit={handleSurveySubmit}
                surveyorName={userName || ''}
                surveyorId={userId || ''}
                isOnline={isOnline}
                onOfflineSave={(data) => saveOffline(data, 'guesthouse')}
              />
            ) : null}
          </TabsContent>

          {/* Hotel manage workspace: dashboard + survey questionnaire — records
              live in their own Records tab (admin) */}
          {canView('hotelManage') && (
            <TabsContent value="hotelManage" className="mt-2 sm:mt-3">
              <div className="space-y-4">
                <Dashboard />
                <SurveyQuestionsSection sector="guesthouse" />
              </div>
            </TabsContent>
          )}

          {canView('hotelData') && (
            <TabsContent value="hotelData" className="mt-2 sm:mt-3">
              <DataList refreshTrigger={refreshTrigger} />
            </TabsContent>
          )}

          {canView('hotelStats') && (
            <TabsContent value="hotelStats" className="mt-2 sm:mt-3">
              <Dashboard />
            </TabsContent>
          )}

          {/* ============ Health facility module ============ */}
          <TabsContent value="healthSurvey" className="mt-2 sm:mt-3">
            {canView('healthSurvey') ? (
              <HealthSurveyForm
                onSubmit={handleSurveySubmit}
                surveyorName={userName || ''}
                surveyorId={userId || ''}
                isOnline={isOnline}
                onOfflineSave={(data) => saveOffline(data, 'health')}
              />
            ) : null}
          </TabsContent>

          {/* Health manage workspace: stats + survey questionnaire — records
              live in their own Records tab (admin) */}
          {canView('healthManage') && (
            <TabsContent value="healthManage" className="mt-2 sm:mt-3">
              <div className="space-y-4">
                <HealthStats />
                <SurveyQuestionsSection sector="health" />
              </div>
            </TabsContent>
          )}

          {canView('healthData') && (
            <TabsContent value="healthData" className="mt-2 sm:mt-3">
              <HealthList refreshTrigger={refreshTrigger} />
            </TabsContent>
          )}

          {canView('healthStats') && (
            <TabsContent value="healthStats" className="mt-2 sm:mt-3">
              <HealthStats />
            </TabsContent>
          )}

          {/* ============ Education module ============ */}
          <TabsContent value="eduSurvey" className="mt-2 sm:mt-3">
            {canView('eduSurvey') ? (
              <EducationSurveyForm
                onSubmit={handleSurveySubmit}
                surveyorName={userName || ''}
                surveyorId={userId || ''}
                isOnline={isOnline}
                onOfflineSave={(data) => saveOffline(data, 'education')}
              />
            ) : null}
          </TabsContent>

          {/* Education manage workspace: stats + survey questionnaire — records
              live in their own Records tab (admin) */}
          {canView('eduManage') && (
            <TabsContent value="eduManage" className="mt-2 sm:mt-3">
              <div className="space-y-4">
                <EducationStats />
                <SurveyQuestionsSection sector="education" />
              </div>
            </TabsContent>
          )}

          {canView('eduData') && (
            <TabsContent value="eduData" className="mt-2 sm:mt-3">
              <EducationList refreshTrigger={refreshTrigger} />
            </TabsContent>
          )}

          {canView('eduStats') && (
            <TabsContent value="eduStats" className="mt-2 sm:mt-3">
              <EducationStats />
            </TabsContent>
          )}

          {/* ============ Agriculture module ============ */}
          <TabsContent value="agriSurvey" className="mt-2 sm:mt-3">
            {canView('agriSurvey') ? (
              <AgricultureSurveyForm
                onSubmit={handleSurveySubmit}
                surveyorName={userName || ''}
                surveyorId={userId || ''}
                isOnline={isOnline}
                onOfflineSave={(data) => saveOffline(data, 'agriculture')}
              />
            ) : null}
          </TabsContent>

          {/* Agriculture manage workspace: stats + survey questionnaire — records
              live in their own Records tab (admin) */}
          {canView('agriManage') && (
            <TabsContent value="agriManage" className="mt-2 sm:mt-3">
              <div className="space-y-4">
                <AgricultureStats />
                <SurveyQuestionsSection sector="agriculture" />
              </div>
            </TabsContent>
          )}

          {canView('agriData') && (
            <TabsContent value="agriData" className="mt-2 sm:mt-3">
              <AgricultureList refreshTrigger={refreshTrigger} />
            </TabsContent>
          )}

          {canView('agriStats') && (
            <TabsContent value="agriStats" className="mt-2 sm:mt-3">
              <AgricultureStats />
            </TabsContent>
          )}

          {/* ============ Small Enterprise module (MSE initiative) ============ */}
          <TabsContent value="mseSurvey" className="mt-2 sm:mt-3">
            {canView('mseSurvey') ? (
              <SmallEnterpriseSurveyForm
                onSubmit={handleSurveySubmit}
                surveyorName={userName || ''}
                surveyorId={userId || ''}
                isOnline={isOnline}
                onOfflineSave={(data) => saveOffline(data, 'small-enterprise')}
              />
            ) : null}
          </TabsContent>

          {/* Small Enterprise manage workspace: full questionnaire manager —
              modify, add or remove survey questions; records in Records tab,
              performance dashboard on its own tab */}
          {canView('mseManage') && (
            <TabsContent value="mseManage" className="mt-2 sm:mt-3">
              <SmeQuestionnaireManager />
            </TabsContent>
          )}

          {canView('mseData') && (
            <TabsContent value="mseData" className="mt-2 sm:mt-3">
              <SmallEnterpriseList refreshTrigger={refreshTrigger} />
            </TabsContent>
          )}

          {/* ============ SME establishment targets: set + distribute (admin) ============ */}
          {canView('mseTargets') && (
            <TabsContent value="mseTargets" className="mt-2 sm:mt-3">
              <SmeTargetManager refreshTrigger={refreshTrigger} />
            </TabsContent>
          )}

          {/* ============ SME performance dashboard: targets vs actual (admin) ============ */}
          {canView('mseDash') && (
            <TabsContent value="mseDash" className="mt-2 sm:mt-3">
              <SmePerformanceDashboard />
            </TabsContent>
          )}

          {/* ============ Bussa Goonofa / Charity initiative — donation campaign ============ */}

          {/* ============ Donation campaign: set goal & distribute (admin) ============ */}
          {canView('charityCampaignSet') && (
            <TabsContent value="charityCampaignSet" className="mt-2 sm:mt-3">
              <CampaignGoalForm refreshTrigger={refreshTrigger} />
            </TabsContent>
          )}

          {/* ============ Donation campaign: record office achievements ============ */}
          <TabsContent value="charityAchievements" className="mt-2 sm:mt-3">
            {canView('charityAchievements') ? (
              <CampaignAchievementForm onSubmit={handleSurveySubmit} userName={userName || ''} isAdmin={isAdmin} />
            ) : null}
          </TabsContent>

          {/* ============ Donation campaign: office-wise goal report (admin) ============ */}
          {canView('charityOfficeReport') && (
            <TabsContent value="charityOfficeReport" className="mt-2 sm:mt-3">
              <CampaignReport refreshTrigger={refreshTrigger} />
            </TabsContent>
          )}

          {/* Charity manage workspace: office report + goal management in one place (admin) */}
          {canView('charityManage') && (
            <TabsContent value="charityManage" className="mt-2 sm:mt-3">
              <div className="space-y-4">
                <CampaignReport refreshTrigger={refreshTrigger} />
                <CampaignGoalForm refreshTrigger={refreshTrigger} />
              </div>
            </TabsContent>
          )}

          {/* ============ Analytics — cross-module insights (admin) ============ */}
          {canView('analytics') && (
            <TabsContent value="analytics" className="mt-2 sm:mt-3">
              <AnalyticsDashboard />
            </TabsContent>
          )}

          {/* ============ Meetings (shared) ============ */}
          {canView('meetings') && (
            <TabsContent value="meetings" className="mt-2 sm:mt-3">
              <MeetingManager />
            </TabsContent>
          )}

          {/* ============ Settings — locations & categories (admin) ============ */}
          {canView('settings') && (
            <TabsContent value="settings" className="mt-2 sm:mt-3">
              <SettingsManager />
            </TabsContent>
          )}

          {/* ============ Attendance module ============ */}
          <TabsContent value="attInd" className="mt-2 sm:mt-3">
            {canView('attInd') ? (isAdmin ? <IndustryAttendanceDashboard /> : <IndustryAttendance />) : null}
          </TabsContent>

          <TabsContent value="attHotel" className="mt-2 sm:mt-3">
            {canView('attHotel') ? (isAdmin ? <AttendanceDashboard /> : <CollectorAttendance />) : null}
          </TabsContent>

          {/* ============ Users (admin) ============ */}
          {canView('admin') && (
            <TabsContent value="admin" className="mt-2 sm:mt-3">
              <AdminPanel />
            </TabsContent>
          )}
        </Tabs>
      </main>

      {/* Footer */}
      <footer className="fixed bottom-0 left-0 right-0 z-40 border-t border-emerald-900/10 bg-white/90 backdrop-blur-xl safe-bottom lg:left-60">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-3 py-1.5 sm:px-4 sm:py-2 lg:max-w-5xl xl:max-w-7xl">
          <span className="truncate text-[10px] text-muted-foreground sm:text-xs">Dhibayyuu Sub-City · Bishoftu City Administration</span>
          <span className={`flex shrink-0 items-center gap-1 text-[10px] sm:text-xs ${isOnline ? 'text-teal-600' : 'text-amber-500'}`}>
            {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {isOnline ? 'Online' : 'Offline'}
          </span>
        </div>
      </footer>
      </div>
      </div>
    </SettingsProvider>
  );
}
