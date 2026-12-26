import {Sponsors,Cameras} from './pages/admin/Broadcast';
import History from './pages/admin/History';
import { lazy, Suspense } from 'react';
const Director = lazy(()=>import('./director/Director'));
import Catalog from './pages/admin/Catalog';
import { createBrowserRouter, createRoutesFromElements, Route, Navigate, RouterProvider } from 'react-router-dom';
import { NotFound, PageFault, WindowFault } from './components/admin/fault';
import { Shell } from './components/admin/shell';
import { LiveProvider } from './contexts/LiveProvider';
import Dashboard from './pages/admin/Dashboard';
import HudPreview from './pages/admin/HudPreview';
import MatchesList, { CompletedMatches } from './pages/admin/MatchesList';
import MatchForm from './pages/admin/MatchForm';
import TeamsList from './pages/admin/TeamsList';
import TeamForm from './pages/admin/TeamForm';
import PlayersList from './pages/admin/PlayersList';
import PlayerForm from './pages/admin/PlayerForm';
import PlayerPositions from './pages/admin/PlayerPositions';
import MapsList from './pages/admin/MapsList';
import MapForm from './pages/admin/MapForm';
import Help from './pages/admin/Help';
import Live from './pages/admin/Live';
import MatchPlayers from './pages/admin/MatchPlayers';
import StreamsList from './pages/admin/StreamsList';
import StreamForm from './pages/admin/StreamForm';
import Backups from './pages/admin/Backups';
import SetupCheck from './pages/admin/SetupCheck';
import Stations from './pages/admin/Stations';
import Overlay from './pages/overlay/Overlay';
import CurrentOverlay from './pages/overlay/CurrentOverlay';

const router = createBrowserRouter(createRoutesFromElements(
      <>
        <Route path="/" element={<Navigate to="/admin/dashboard" replace />} />

        {/* Admin Routes */}
        <Route element={<Shell />} errorElement={<WindowFault />}>
          <Route errorElement={<PageFault />}>
          <Route path="/admin">
            <Route index element={<Navigate to="/admin/dashboard" replace />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="matches/:id/live" element={<Live />} />
            <Route path="matches/:id/players" element={<MatchPlayers />} />
            <Route path="matches/:id/history" element={<History />} />
            <Route path="matches" element={<MatchesList />} />
            <Route path="completed" element={<CompletedMatches />} />
            <Route path="matches/new" element={<MatchForm />} />
            <Route path="matches/:id/edit" element={<MatchForm />} />
            <Route path="streams" element={<StreamsList />} />
            <Route path="streams/new" element={<StreamForm key="new" />} />
            <Route path="streams/:id/edit" element={<StreamForm key="edit" />} />
            <Route path="teams" element={<TeamsList />} />
            <Route path="teams/new" element={<TeamForm />} />
            <Route path="teams/:id/edit" element={<TeamForm />} />
            <Route path="players" element={<PlayersList />} />
            <Route path="players/new" element={<PlayerForm />} />
            <Route path="players/:id/edit" element={<PlayerForm />} />
            <Route path="players/:id/positions" element={<PlayerPositions />} />
            <Route path="maps" element={<MapsList />} />
            <Route path="maps/new" element={<MapForm />} />
            <Route path="maps/:id/edit" element={<MapForm />} />
            <Route path="tournaments" element={<Catalog key="events" section="tournaments" />} />
            <Route path="rulesets" element={<Catalog key="rulesets" section="rulesets" />} />
            <Route path="huds" element={<HudPreview />} />
            {/* Former pages */}
            {(['stages','organizers'] as const).map(path=><Route key={path} path={path+'/*'} element={<Navigate to="/admin/tournaments" replace />} />)}
            <Route path="map_pools" element={<Navigate to="/admin/maps" replace />} />
            <Route path="themes" element={<Navigate to="/admin/huds" replace />} />
            <Route path="history" element={<Navigate to="/admin/completed" replace />} />
            <Route path="assets" element={<Navigate to="/admin/sponsors" replace />} />
            <Route path="live" element={<Navigate to="/admin/matches" replace />} />
            <Route path="preview" element={<Navigate to="/admin/matches" replace />} />
            {(['settings','integrations'] as const).map(path=><Route key={path} path={path} element={<Navigate to="/admin/dashboard" replace />} />)}
            <Route path="templates/*" element={<Navigate to="/admin/huds" replace />} />
            <Route path="backups" element={<Backups/>}/>
            <Route path="check" element={<SetupCheck/>}/>
            <Route path="stations" element={<Stations/>}/>
            <Route path="sponsors" element={<Sponsors/>}/>
            <Route path="cameras" element={<Cameras/>}/>
            <Route path="help" element={<Help />} />
          </Route>
          <Route path="*" element={<NotFound />} />
          </Route>
        </Route>

        <Route path="/preview/:hudId/:mode?" element={<Overlay />} />
        <Route path="/director/console/:matchId?" errorElement={<WindowFault />} element={<Suspense fallback={null}><LiveProvider><Director /></LiveProvider></Suspense>} />
        <Route path="/director" element={<Navigate to="/director/console" replace />} />
        <Route path="/director/dock/:matchId?" errorElement={<WindowFault />} element={<Suspense fallback={null}><LiveProvider><Director dock /></LiveProvider></Suspense>} />
        <Route path="/director/dock/station/:stationId" errorElement={<WindowFault />} element={<Suspense fallback={null}><LiveProvider><Director dock /></LiveProvider></Suspense>} />
        {/* Overlay Route */}
        <Route path="/overlay/station/:stationId" element={<CurrentOverlay />} />
        <Route path="/overlay/live" element={<CurrentOverlay />} />
        <Route path="/overlay/:matchId" element={<Overlay />} />
        {/* A wrong link in OBS must not put the admin on air. */}
        <Route path="/overlay/*" element={null} />
      </>
));

function App() {
  return <RouterProvider router={router} />;
}

export default App;
