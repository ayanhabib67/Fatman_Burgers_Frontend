import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import AppLayout from '@/shared/components/AppLayout';
import PageLoader from '@/shared/components/PageLoader';
import ErrorBoundary from '@/shared/components/ErrorBoundary';
import { useHrAuth } from '@/shared/hr/HrAuthContext';
import { TILL_URL, firstPageFor } from '@/modules/registry';

const HrHomePage = lazy(() =>
  import('@/modules/hr').then((m) => ({ default: m.HrHomePage }))
);
const DirectoryPage = lazy(() =>
  import('@/modules/hr').then((m) => ({ default: m.DirectoryPage }))
);
const EmployeeFormPage = lazy(() =>
  import('@/modules/hr').then((m) => ({ default: m.EmployeeFormPage }))
);
const ShiftsPage = lazy(() =>
  import('@/modules/hr').then((m) => ({ default: m.ShiftsPage }))
);
const DevicesPage = lazy(() =>
  import('@/modules/hr').then((m) => ({ default: m.DevicesPage }))
);
const AttendancePage = lazy(() =>
  import('@/modules/hr').then((m) => ({ default: m.AttendancePage }))
);
const EmployeeAttendancePage = lazy(() =>
  import('@/modules/hr').then((m) => ({ default: m.EmployeeAttendancePage }))
);
const StaffBoardPage = lazy(() =>
  import('@/modules/hr').then((m) => ({ default: m.StaffBoardPage }))
);
const LeavePage = lazy(() =>
  import('@/modules/hr').then((m) => ({ default: m.LeavePage }))
);
const CorrectionsPage = lazy(() =>
  import('@/modules/hr').then((m) => ({ default: m.CorrectionsPage }))
);
const OvertimePage = lazy(() =>
  import('@/modules/hr').then((m) => ({ default: m.OvertimePage }))
);
const PunchLogsPage = lazy(() =>
  import('@/modules/hr').then((m) => ({ default: m.PunchLogsPage }))
);

const PermissionsPage = lazy(() =>
  import('@/modules/access').then((m) => ({ default: m.PermissionsPage }))
);
const ActivityPage = lazy(() =>
  import('@/modules/activity').then((m) => ({ default: m.ActivityPage }))
);

/** `need`: any of these permissions opens the page. Without one the person lands on their first page. */
function LazyRoute({ need, superOnly = false, children }) {
  const { user, can } = useHrAuth();
  const { pathname } = useLocation();
  if (superOnly ? !user?.isSuper : need && !can(...need)) {
    const first = firstPageFor(user, can);
    return first && first !== pathname ? <Navigate to={first} replace /> : <ToTill />;
  }
  return (
    <ErrorBoundary>
      <Suspense fallback={<PageLoader />}>{children}</Suspense>
    </ErrorBoundary>
  );
}

/** Their own month, or everyone's with Attendance. */
function TimesheetRoute() {
  const { employeeId } = useParams();
  const { user } = useHrAuth();
  const own = employeeId === 'me' || employeeId === user?._id;
  return (
    <LazyRoute need={own ? ['hr.mine', 'hr.attendance'] : ['hr.attendance']}>
      <EmployeeAttendancePage />
    </LazyRoute>
  );
}

function RequireHr({ children }) {
  const { user, loading } = useHrAuth();
  if (loading) return <PageLoader label="Checking session…" />;
  // Signing in happens on the till only (email and password), 15 Dec 2026
  return user ? children : <ToTill />;
}

/** The till at /till/ is the one front door: HR has no sign-in page of its own. */
function ToTill() {
  window.location.replace(TILL_URL);
  return <PageLoader label="Opening FatMan…" />;
}

export default function AppRouter() {
  return (
    <Routes>
      <Route path="/hr/login" element={<ToTill />} />

      <Route
        element={
          <RequireHr>
            <AppLayout />
          </RequireHr>
        }
      >
        <Route
          path="/hr"
          element={
            <LazyRoute need={['hr.home', 'hr.mine']}>
              <HrHomePage />
            </LazyRoute>
          }
        />
        <Route
          path="/hr/staff"
          element={
            <LazyRoute need={['hr.board']}>
              <StaffBoardPage />
            </LazyRoute>
          }
        />
        <Route
          path="/hr/directory"
          element={
            <LazyRoute need={['hr.staff']}>
              <DirectoryPage />
            </LazyRoute>
          }
        />
        <Route
          path="/hr/directory/new"
          element={
            <LazyRoute need={['hr.staff.add']}>
              <EmployeeFormPage />
            </LazyRoute>
          }
        />
        <Route
          path="/hr/directory/:id"
          element={
            <LazyRoute need={['hr.staff.edit']}>
              <EmployeeFormPage />
            </LazyRoute>
          }
        />
        <Route
          path="/hr/shifts"
          element={
            <LazyRoute need={['hr.shifts']}>
              <ShiftsPage />
            </LazyRoute>
          }
        />
        <Route
          path="/hr/devices"
          element={
            <LazyRoute need={['hr.devices']}>
              <DevicesPage />
            </LazyRoute>
          }
        />
        <Route
          path="/hr/attendance"
          element={
            <LazyRoute need={['hr.attendance']}>
              <AttendancePage />
            </LazyRoute>
          }
        />
        <Route
          path="/hr/attendance/:employeeId"
          element={
            <TimesheetRoute />
          }
        />
        {/* The month list is gone: each person's timesheet opens from Attendance. */}
        <Route path="/hr/timesheets" element={<Navigate to="/hr/attendance" replace />} />
        <Route
          path="/hr/timesheets/:employeeId"
          element={
            <TimesheetRoute />
          }
        />
        <Route
          path="/hr/logs"
          element={
            <LazyRoute need={['hr.logs']}>
              <PunchLogsPage />
            </LazyRoute>
          }
        />
        <Route
          path="/hr/leave"
          element={
            <LazyRoute need={['hr.leave', 'hr.mine']}>
              <LeavePage />
            </LazyRoute>
          }
        />
        <Route
          path="/hr/corrections"
          element={
            <LazyRoute need={['hr.corrections', 'hr.mine']}>
              <CorrectionsPage />
            </LazyRoute>
          }
        />
        <Route
          path="/hr/permissions"
          element={
            <LazyRoute superOnly>
              <PermissionsPage />
            </LazyRoute>
          }
        />
        <Route
          path="/hr/activity"
          element={
            <LazyRoute superOnly>
              <ActivityPage />
            </LazyRoute>
          }
        />
        <Route
          path="/hr/overtime"
          element={
            <LazyRoute need={['hr.overtime']}>
              <OvertimePage />
            </LazyRoute>
          }
        />
      </Route>

      <Route path="/" element={<ToTill />} />
      <Route path="*" element={<Navigate to="/hr" replace />} />
    </Routes>
  );
}
