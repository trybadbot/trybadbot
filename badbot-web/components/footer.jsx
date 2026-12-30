import Link from 'next/link';
import strings from '@script/locale';

function Footer() {
    return (
        <div className="favfooter">
            <div>
                <span>{strings.formatString(strings.rights, new Date().getFullYear())}</span>
            </div>
            <div>
                <div className="center">
                    <a href="mailto:hi@probot.io">{strings.contact_us}</a>-
                    <Link href="/terms-of-use">{strings.tos_title}</Link>-
                    <Link href="/privacy-policy">{strings.pp_title}</Link>-
                    <Link href="/refund-policy">{strings.rp_title}</Link>
                </div>
            </div>
        </div>
    );
}

export default Footer;
