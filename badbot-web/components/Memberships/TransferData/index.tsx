import style from '@style/userPremium.module.css';
import strings from '@script/locale';
import { useState } from 'react';
import TransferDataModal from './Modal';

export default function TransferData({ disabled = false }: { disabled?: boolean }) {
    const [openModal, setOpenModal] = useState(false);

    return (
        <div className={style.transfer__wrapper}>
            <div className={style['transfer__title-description']}>
                <h2 className={disabled ? 'tw-cursor-default tw-opacity-50' : ''}>
                    {strings.membership_transfer_title}
                </h2>
                <p className={disabled ? 'tw-cursor-default tw-opacity-50' : ''}>
                    {strings.membership_transfer_description}
                </p>
            </div>
            <button
                className={style['membership__button']}
                disabled={disabled}
                style={disabled ? { opacity: 0.5, cursor: 'not-allowed' } : {}}
                onClick={() => !disabled && setOpenModal(true)}
            >
                {strings.membership_transfer_title || 'Transfer your data'}
            </button>
            <TransferDataModal openModal={openModal} setOpenModal={setOpenModal} />
        </div>
    );
}
