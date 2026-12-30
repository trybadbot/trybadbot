import Modal from 'react-modal';
import React, { useContext } from 'react';
import { Context } from '../../scripts/_context';
import strings from '@script/locale';

export default function InvoiceCancelModal({ invoiceId, isOpen, onClose, onConfirm }) {
    const { rtl } = useContext(Context);

    return (
        <Modal
            className={` smallModal modal__checkout postion-realtive bg-modal tw-w-[49%] bg-command${rtl ? 'rtl' : ''}`}
            overlayClassName={'ReactModal__Overlay make-scroll-modal pt-20 pb-20'}
            ariaHideApp={false}
            parentSelector={() => document.getElementById('main')}
            isOpen={isOpen}
        >
            <div className="tw-p-5">
                <div className="tw-flex tw-min-h-20 tw-flex-col">
                    <div className="tw-w-100 tw-flex tw-flex-row tw-justify-center">
                        <h2 className="tw-self-center tw-text-center">
                            {strings.invoice_cancel_modal_title || '' + 'Do you really want to cancel this invoice?'}
                        </h2>
                        <button
                            className="btn btn_close_checkout"
                            style={{
                                right: `${rtl ? '' : 0}`,
                                left: `${rtl ? 0 : ''}`,
                            }}
                            onClick={() => onClose(false)}
                        >
                            <i className="fas fa-times"></i>
                        </button>
                    </div>
                    <div className="tw-flex tw-flex-row tw-justify-center tw-space-x-4">
                        <button onClick={() => onConfirm(invoiceId)} className="btn btn-danger btn-icon">
                            {strings.cancel_invoice_confirm || 'Yes, cancel Invoice'}
                        </button>
                    </div>
                </div>
            </div>
        </Modal>
    );
}
