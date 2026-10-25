import { useState, useEffect } from 'react';
import { Mail, Plus, Trash2, CheckCircle, Clock, Send, Save, Edit2, X } from 'lucide-react';
import { SupabaseService } from '@/services/SupabaseService';
import { AccountEmailService, type AccountEmailState } from '@/services/AccountEmailService';
import LoadingSquares from '../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';
import { useBusy } from '@/utils/busyRegistry';
import { WyrdSelect } from '@/components/ui/WyrdSelect';

interface EmailConfig {
  status: 'pending' | 'verified' | null;
  dnsRecords: DNSRecord[];
}

interface DNSRecord {
  type: string;
  name: string;
  value: string;
}

interface EmailTemplate {
  id: string;
  name: string;
  subject: string;
  html_body: string;
}

interface EmailPanelProps {
  projectId: string | null;
}

async function getAuthHeader() {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  return { 'Content-Type': 'application/json', Authorization };
}

export function EmailPanel({ projectId }: EmailPanelProps) {
  const [emailConfig, setEmailConfig] = useState<EmailConfig | null>(null);
  const { t } = useForgeLang();
  const [sendingDomain, setSendingDomain] = useState('');
  const [isSettingUp, setIsSettingUp] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [editingTemplate, setEditingTemplate] = useState<EmailTemplate | null>(null);
  const [newTemplate, setNewTemplate] = useState<Partial<EmailTemplate> | null>(null);
  const [testEmail, setTestEmail] = useState('');
  const [testTemplate, setTestTemplate] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  useBusy('email', isSettingUp || isSending || isRetrying);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [acctState, setAcctState] = useState<AccountEmailState | null>(null);

  const retryAccountEmail = async () => {
    if (!projectId) return;
    setIsRetrying(true);
    setError(null);
    const ok = await AccountEmailService.activate(projectId);
    setAcctState(await AccountEmailService.status(projectId));
    if (!ok) setError(t('email.acct.retryFailed'));
    setIsRetrying(false);
  };

  useEffect(() => {
    if (!projectId) return;
    AccountEmailService.status(projectId).then(setAcctState);
    loadStatus();
    loadTemplates();
  }, [projectId]);

  const loadStatus = async () => {
    if (!projectId) return;
    try {
      const headers = await getAuthHeader();
      const response = await fetch(`/api/email/${projectId}/status`, { headers });
      const data = await response.json();
      setEmailConfig(data);
    } catch { /* ignore */ }
  };

  const loadTemplates = async () => {
    if (!projectId) return;
    try {
      const headers = await getAuthHeader();
      const response = await fetch(`/api/email/${projectId}/templates`, { headers });
      const data = await response.json();
      setTemplates(Array.isArray(data) ? data : []);
    } catch { /* ignore */ }
  };

  const setupDomain = async () => {
    if (!sendingDomain.trim() || !projectId) return;
    setIsSettingUp(true);
    setError(null);
    try {
      const headers = await getAuthHeader();
      const response = await fetch(`/api/email/setup/${projectId}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ sendingDomain: sendingDomain.trim() }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || t('email.setupFailed'));
        return;
      }
      setEmailConfig({ status: 'pending', dnsRecords: data.dnsRecords || [] });
    } catch (e: any) {
      setError(e?.message || t('email.setupFailed'));
    } finally {
      setIsSettingUp(false);
    }
  };

  const checkVerification = async () => {
    if (!projectId) return;
    setIsCheckingStatus(true);
    try {
      const headers = await getAuthHeader();
      const response = await fetch(`/api/email/${projectId}/status`, { headers });
      const data = await response.json();
      setEmailConfig(data);
      if (data.status === 'verified') {
        setSuccessMsg(t('email.verifiedMsg'));
        setTimeout(() => setSuccessMsg(null), 3000);
      }
    } finally {
      setIsCheckingStatus(false);
    }
  };

  const saveTemplate = async (template: Partial<EmailTemplate>) => {
    if (!projectId) return;
    const headers = await getAuthHeader();
    if (template.id) {
      await fetch(`/api/email/${projectId}/templates/${template.id}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(template),
      });
    } else {
      await fetch(`/api/email/${projectId}/templates`, {
        method: 'POST',
        headers,
        body: JSON.stringify(template),
      });
    }
    setEditingTemplate(null);
    setNewTemplate(null);
    await loadTemplates();
  };

  const deleteTemplate = async (templateId: string) => {
    if (!(await wyrdConfirm({ message: t('email.deleteConfirm'), confirmLabel: t('dialog.delete'), danger: true }))) return;
    const headers = await getAuthHeader();
    await fetch(`/api/email/${projectId}/templates/${templateId}`, { method: 'DELETE', headers });
    await loadTemplates();
  };

  const sendTestEmail = async () => {
    if (!testEmail || !testTemplate || !projectId) return;
    setIsSending(true);
    setError(null);
    try {
      const headers = await getAuthHeader();
      const response = await fetch(`/api/email/${projectId}/send`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ to: testEmail, templateName: testTemplate, variables: {} }),
      });
      const data = await response.json();
      if (!response.ok) { setError(data.error || t('email.sendFailed')); return; }
      setSuccessMsg(t('email.sentMsg'));
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (e: any) {
      setError(e?.message || t('email.sendFailed'));
    } finally {
      setIsSending(false);
    }
  };

  if (!projectId) {
    return <div className="text-center text-neutral-500 py-8 text-sm">{t('email.needProject')}</div>;
  }

  const TemplateEditor = ({ template, onSave, onCancel }: { template: Partial<EmailTemplate>; onSave: (t: Partial<EmailTemplate>) => void; onCancel: () => void }) => {
    const [local, setLocal] = useState(template);
    return (
      <div className="bg-background/50 border border-border border-l-4 border-l-primary rounded-lg p-4 space-y-3">
        <input
          type="text"
          placeholder={t('email.tpl.name')}
          value={local.name || ''}
          onChange={e => setLocal(p => ({ ...p, name: e.target.value }))}
          className="w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
        />
        <input
          type="text"
          placeholder={t('email.tpl.subject')}
          value={local.subject || ''}
          onChange={e => setLocal(p => ({ ...p, subject: e.target.value }))}
          className="w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
        />
        <div>
          <p className="text-xs text-muted-foreground mb-1">{t('email.tpl.bodyHint')}</p>
          <textarea
            placeholder="<h1>Hello {{name}}</h1><p>Welcome!</p>"
            value={local.html_body || ''}
            onChange={e => setLocal(p => ({ ...p, html_body: e.target.value }))}
            rows={6}
            className="w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground font-mono focus:border-primary focus:outline-none resize-y"
          />
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => onSave(local)}
            disabled={!local.name || !local.subject}
            className="nebu-cta px-4 py-1.5 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white rounded text-sm font-medium transition-colors flex items-center gap-1.5"
          >
            <Save size={13} />
            {t('common.save')}
          </button>
          <button onClick={onCancel} className="px-4 py-1.5 bg-secondary hover:bg-accent text-foreground border border-border rounded text-sm transition-colors flex items-center gap-1.5">
            <X size={13} />
            {t('common.cancel')}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="bg-red-900/20 border border-red-700/40 rounded-lg p-3 text-sm text-red-400">{error}</div>
      )}
      {successMsg && (
        <div className="bg-emerald-900/20 border border-emerald-700/40 rounded-lg p-3 text-sm text-emerald-400 flex items-center gap-2">
          <CheckCircle size={14} />
          {successMsg}
        </div>
      )}

      {/* Correos de cuenta (confirmar, recuperar contraseña): sólo en sitios con cuentas */}
      {acctState !== 'none' && acctState !== null && (
        <div className="bg-background/50 rounded-lg p-4 border border-border border-l-4 border-l-primary flex items-center justify-between gap-3">
          <span className="text-sm text-foreground">
            {t('email.acct.label')}: {t(acctState === 'active' ? 'email.acct.active' : acctState === 'inactive' ? 'email.acct.inactive' : 'email.acct.unknown')}
          </span>
          {acctState !== 'active' && (
            <button
              onClick={retryAccountEmail}
              disabled={isRetrying}
              className="px-3 py-1.5 bg-secondary hover:bg-accent text-foreground border border-border rounded text-sm transition-colors disabled:opacity-50"
            >
              {t('email.acct.retry')}
            </button>
          )}
        </div>
      )}

      {/* Section A: Sending domain */}
      <div className="bg-background/50 rounded-lg p-4 border border-border border-l-4 border-l-primary">
        <h3 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-2">
          <Mail size={14} />
          {t('email.sendingDomain')}
        </h3>

        {!emailConfig?.status ? (
          <div className="flex gap-2">
            <input
              type="text"
              placeholder={t('email.domainPlaceholder')}
              value={sendingDomain}
              onChange={e => setSendingDomain(e.target.value)}
              className="flex-1 bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
            <button
              onClick={setupDomain}
              disabled={isSettingUp || !sendingDomain.trim()}
              className="nebu-cta px-4 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white rounded text-sm font-medium transition-colors flex items-center gap-2"
            >
              {isSettingUp ? <LoadingSquares size={14} /> : <Plus size={14} />}
              {t('email.setup')}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              {emailConfig.status === 'verified'
                ? <CheckCircle size={14} className="text-emerald-500" />
                : <Clock size={14} className="text-muted-foreground animate-pulse" />}
              <span className={`text-sm font-medium ${emailConfig.status === 'verified' ? 'text-emerald-500' : 'text-foreground'}`}>
                {emailConfig.status === 'verified' ? t('email.verified') : t('email.pending')}
              </span>
              {emailConfig.status === 'pending' && (
                <button
                  onClick={checkVerification}
                  disabled={isCheckingStatus}
                  className="ml-auto text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                >
                  {isCheckingStatus ? <LoadingSquares size={11} /> : null}
                  {t('email.check')}
                </button>
              )}
            </div>

            {emailConfig.dnsRecords && emailConfig.dnsRecords.length > 0 && emailConfig.status === 'pending' && (
              <div>
                <p className="text-xs text-muted-foreground mb-2">{t('email.dnsIntro')}</p>
                <div className="overflow-x-auto border border-border rounded-lg">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-muted text-muted-foreground border-b border-border">
                        <th className="text-left px-3 py-2 font-medium">{t('email.dns.type')}</th>
                        <th className="text-left px-3 py-2 font-medium">{t('email.dns.name')}</th>
                        <th className="text-left px-3 py-2 font-medium">{t('email.dns.value')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {emailConfig.dnsRecords.map((record, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2 font-mono text-foreground">{record.type}</td>
                          <td className="px-3 py-2 font-mono text-foreground max-w-[120px] truncate">{record.name}</td>
                          <td className="px-3 py-2 font-mono text-foreground max-w-[200px] truncate">{record.value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Section B: Templates */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-neutral-200 flex items-center gap-2">
            {t('email.templates')}
          </h3>
          {!newTemplate && (
            <button
              onClick={() => setNewTemplate({ name: '', subject: '', html_body: '' })}
              className="text-xs text-primary hover:text-primary/80 flex items-center gap-1 transition-colors"
            >
              <Plus size={12} />
              {t('email.newTemplate')}
            </button>
          )}
        </div>

        {newTemplate && (
          <TemplateEditor
            template={newTemplate}
            onSave={saveTemplate}
            onCancel={() => setNewTemplate(null)}
          />
        )}

        {templates.length === 0 && !newTemplate ? (
          <p className="text-neutral-500 text-sm text-center py-4">{t('email.noTemplates')}</p>
        ) : (
          templates.map(template => (
            <div key={template.id}>
              {editingTemplate?.id === template.id ? (
                <TemplateEditor
                  template={editingTemplate}
                  onSave={saveTemplate}
                  onCancel={() => setEditingTemplate(null)}
                />
              ) : (
                <div className="flex items-center gap-3 bg-neutral-800/50 p-3 rounded border border-neutral-700 group">
                  <Mail size={13} className="text-neutral-500 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-neutral-200">{template.name}</p>
                    <p className="text-xs text-neutral-500 truncate">{template.subject}</p>
                  </div>
                  <button
                    onClick={() => setEditingTemplate(template)}
                    className="p-1.5 text-neutral-500 hover:text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all"
                    aria-label={t('email.editTemplate', { name: template.name })}
                  >
                    <Edit2 size={12} />
                  </button>
                  <button
                    onClick={() => deleteTemplate(template.id)}
                    className="p-1.5 text-neutral-500 hover:text-red-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all"
                    aria-label={t('email.deleteTemplate', { name: template.name })}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Section C: Test send */}
      {emailConfig?.status === 'verified' && templates.length > 0 && (
        <div className="bg-background/50 rounded-lg p-4 border border-border border-l-4 border-l-primary">
          <h3 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-2">
            <Send size={14} />
            {t('email.testSend')}
          </h3>
          <div className="space-y-3">
            <input
              type="email"
              placeholder={t('email.recipient')}
              value={testEmail}
              onChange={e => setTestEmail(e.target.value)}
              className="w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
            <WyrdSelect
              className="w-full"
              value={testTemplate}
              placeholder={t('email.selectTemplate')}
              ariaLabel={t('email.selectTemplate')}
              options={templates.map(tpl => ({ value: tpl.name, label: tpl.name }))}
              onChange={setTestTemplate}
            />
            <button
              onClick={sendTestEmail}
              disabled={isSending || !testEmail || !testTemplate}
              className="nebu-cta px-4 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white rounded text-sm font-medium transition-colors flex items-center gap-2"
            >
              {isSending ? <LoadingSquares size={14} /> : <Send size={14} />}
              {isSending ? t('email.sending') : t('email.sendTest')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
