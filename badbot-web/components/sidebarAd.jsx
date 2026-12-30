import { useEffect } from 'react';

export function SidebarAd() {
    useEffect(() => {
        if (typeof window !== 'undefined') {
            window.googletag = window.googletag || { cmd: [] };
            window.googletag.cmd.push(function () {
                window.googletag.display('div-gpt-ad-1773857316442-0');
            });
        }
    }, []);

    return (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '20px 0' }}>
            {/* /22280732/probot-sidebar */}
            <div id="div-gpt-ad-1773857316442-0" style={{ minWidth: '300px', minHeight: '50px' }}></div>
        </div>
    );
}
