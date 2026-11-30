import { Copy, Download, FileText, Image, Inbox, Laptop, Share, Smartphone, Sparkles, Type } from 'lucide-react';

/**
 * The left side of the sign-in pages: what Catch-all Desk is, in one line,
 * and the three steps of using it. Returns two grid items (the lead and the
 * steps) so the entry page can put the sign-in card between them on a phone.
 */
export function WelcomeIntro() {
  return (
    <>
      <div className="welcome-lead">
        <p className="welcome-eyebrow">
          <Sparkles size={16} aria-hidden="true" />
          One desk for all your devices
        </p>
        <h1 className="welcome-title">
          Drop it in here. <span>Pick it up over there.</span>
        </h1>
        <p className="welcome-summary">
          Put a note, photo or document on your desk from your phone, and it’s
          already waiting on your computer. No emailing yourself, no cables.
        </p>
      </div>
      <section className="welcome-steps" aria-labelledby="welcome-steps-title">
        <h2 id="welcome-steps-title">How it works</h2>
        <ol>
          <li className="welcome-step">
            <div className="welcome-step-top">
              <span className="welcome-step-icon"><Smartphone size={24} aria-hidden="true" /></span>
              <span className="welcome-step-number" aria-hidden="true">1</span>
            </div>
            <div className="welcome-step-text">
              <h3>Drop it in</h3>
              <p>Paste, type, snap or upload on any device.</p>
            </div>
            <div className="welcome-step-extra" aria-hidden="true">
              <span className="welcome-chip welcome-chip-text"><Type size={14} />Text</span>
              <span className="welcome-chip welcome-chip-photo"><Image size={14} />Photo</span>
              <span className="welcome-chip welcome-chip-file"><FileText size={14} />PDF</span>
            </div>
          </li>
          <li className="welcome-step welcome-step-desk">
            <div className="welcome-step-top">
              <span className="welcome-step-icon"><Inbox size={24} aria-hidden="true" /></span>
              <span className="welcome-step-number" aria-hidden="true">2</span>
            </div>
            <div className="welcome-step-text">
              <h3>It lands on your desk</h3>
              <p>Everything waits in one list, synced across your devices.</p>
            </div>
            <div className="welcome-step-extra welcome-step-lines" aria-hidden="true">
              <span /><span /><span />
            </div>
          </li>
          <li className="welcome-step">
            <div className="welcome-step-top">
              <span className="welcome-step-icon"><Laptop size={24} aria-hidden="true" /></span>
              <span className="welcome-step-number" aria-hidden="true">3</span>
            </div>
            <div className="welcome-step-text">
              <h3>Pick it up anywhere</h3>
              <p>Copy, share or download it on your other device.</p>
            </div>
            <div className="welcome-step-extra welcome-step-actions" aria-hidden="true">
              <span><Copy size={16} /></span>
              <span><Share size={16} /></span>
              <span><Download size={16} /></span>
            </div>
          </li>
        </ol>
      </section>
    </>
  );
}
