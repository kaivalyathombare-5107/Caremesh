import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { StoreProvider } from './lib/store';
import LandingPage from './app/page';
import LoginPage from './app/login/page';
import JoinPage from './app/join/page';
import JoinPatientPage from './app/join/patient/page';
import JoinHospitalPage from './app/join/hospital/page';
import JoinCoordinatorPage from './app/join/coordinator/page';
import GovernmentIntegrationPage from './app/government-integration/page';
import PatientLayout from './app/patient/layout';
import PatientDashboardPage from './app/patient/page';
import NearbyPage from './app/patient/nearby/page';
import SosPage from './app/patient/sos/page';
import GuidePage from './app/patient/guide/page';
import ProfilePage from './app/patient/profile/page';
import HospitalPage from './app/hospital/page';
import CoordinatorPage from './app/coordinator/page';
import SmsSimulatorPage from './app/sms/page';
import TrackCasePage from './app/track/page';

export default function App() {
  return (
    <StoreProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/join" element={<JoinPage />} />
          <Route path="/join/patient" element={<JoinPatientPage />} />
          <Route path="/join/hospital" element={<JoinHospitalPage />} />
          <Route path="/join/coordinator" element={<JoinCoordinatorPage />} />
          <Route path="/join/:role" element={<LoginPage />} />
          <Route path="/government-integration" element={<GovernmentIntegrationPage />} />

          <Route path="/patient" element={<PatientLayout />}>
            <Route index element={<PatientDashboardPage />} />
            <Route path="nearby" element={<NearbyPage />} />
            <Route path="sos" element={<SosPage />} />
            <Route path="guide" element={<GuidePage />} />
            <Route path="profile" element={<ProfilePage />} />
          </Route>

          <Route path="/hospital" element={<HospitalPage title="Incoming SOS" initialTab="incoming" />} />
          <Route path="/hospital/capacity" element={<HospitalPage title="Capacity" initialTab="capacity" />} />
          <Route path="/hospital/supplies" element={<HospitalPage title="Supply Requests" initialTab="capacity" />} />
          <Route path="/hospital/callbacks" element={<HospitalPage title="Remote Callbacks" initialTab="callbacks" />} />
          <Route path="/hospital/profile" element={<HospitalPage title="Profile" initialTab="incoming" />} />

          <Route path="/coordinator" element={<CoordinatorPage title="Live Map" section="map" />} />
          <Route path="/coordinator/allocation" element={<CoordinatorPage title="Supply Allocation" section="allocation" />} />
          <Route path="/coordinator/export" element={<CoordinatorPage title="Export" section="export" />} />

          <Route path="/sms" element={<SmsSimulatorPage />} />
          <Route path="/track/:caseId" element={<TrackCasePage />} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </StoreProvider>
  );
}
