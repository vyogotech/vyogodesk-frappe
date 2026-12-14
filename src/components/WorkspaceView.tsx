import React from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { PageRegistry } from '../core/registry/PageRegistry';
import { useWorkspaces } from '../hooks/useWorkspaces';
import { WorkspaceDashboard } from './WorkspaceDashboard';

const WorkspaceView: React.FC = () => {
  const { workspaceName } = useParams<{ workspaceName: string }>();
  const navigate = useNavigate();
  const { workspaces, isLoading } = useWorkspaces();

  const workspace = workspaces.find(w => w.name === workspaceName);

  const handleShortcutClick = (shortcutName: string) => {
    const matched = workspace?.shortcuts.find(
      (sc) => sc.label === shortcutName || sc.link_to === shortcutName
    );
    const target = matched?.link_to || shortcutName;
    if (matched?.type === 'Dashboard') {
      navigate(`/dashboard/${encodeURIComponent(target)}`);
      return;
    }
    if (matched?.type === 'Report') {
      navigate(`/reports/${encodeURIComponent(target)}`);
      return;
    }
    if (matched?.type === 'Page') {
      if (PageRegistry.has(target)) {
        navigate(`/page/${encodeURIComponent(target)}`);
      }
      return;
    }
    if (shortcutName === 'Dashboard') {
      navigate('/dashboard');
    } else {
      // Most shortcuts are doctype names, navigate to the list view
      navigate(`/doctype/${target}`);
    }
  };

  if (isLoading) {
    return (
      <div className="p-6">
        <div className="animate-pulse">
          <div className="h-8 bg-muted rounded w-1/3 mb-6"></div>
          <div className="grid grid-cols-12 gap-4">
            {[...Array(8)].map((_, i) => (
              <div key={i} className="col-span-3 h-20 bg-muted rounded"></div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!workspace) {
    return (
      <div className="p-6">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-4">Workspace Not Found</h1>
          <p className="text-muted-foreground">
            The workspace "{workspaceName}" could not be found.
          </p>
        </div>
      </div>
    );
  }

  return <WorkspaceDashboard workspace={workspace} onShortcutClick={handleShortcutClick} />;
};

export default WorkspaceView;