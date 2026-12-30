import { useState, useContext } from 'react';
import { useRouter } from 'next/router';
import { Context } from '@script/_context';
import strings from '@script/locale';

export default function AlertBox({ user }) {
    const router = useRouter();
    const { rtl } = useContext(Context);
    const [open, setOpen] = useState(localStorage?.getItem('is-alertbox-open'));

    const toggleOpen = () => {
        setOpen(!open);
        localStorage.setItem('is-alertbox-open', open);
    };

    return (
        <div className={`alert-box${open ? ' open' : ''}${rtl ? ' rtl' : ''}`}>
            <div className="alert-box__header" onClick={toggleOpen}>
                <div>
                    <i className="fas fa-credit-card"></i>
                    <span>{strings.formatString(strings.invoices_due_title, user.due?.invoices)}</span>
                </div>
                <i className={`fas fa-chevron-${open ? 'up' : 'down'} pointer`}></i>
            </div>
            <div className="alert-box__body">
                <p>{strings.formatString(strings.invoices_due_description, user.due?.invoices, user.due?.amount)}</p>
            </div>
            <div className="alert-box__actions">
                <button className="btn btn-secondary" onClick={() => router.push('/premium/manage#billing')}>
                    {strings.pay_all}
                </button>
            </div>
        </div>
    );
}
