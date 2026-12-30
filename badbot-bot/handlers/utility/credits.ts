const wait = {};
import getTargetMember from '../../assets/get_target_member';
import checkAllow from '../../assets/command_allow';
//import tg from '../../base/telegram';
import disableSpams from '../../assets/spam_protection';
const REQUIRED_AGE = 1000 * 60 * 60 * 24 * 30;
import config from '../../base/config';
import AutoDelete from '../../assets/auto_delete';
import fetch from 'node-fetch';
import bot from '../../base/bot';
import { default as databaseService } from '../../services/database';
import { redis } from '../../base/redis';
import { transferCredits, TransferError } from './credits_transfer';
import { MAX_CREDITS, grossForNet, netForGross, parseTransferAmount, resolveTransferRequest } from './credits_amount';
import { GuildResult } from '../../types/guild_result';
import { Message } from 'eris';
import Logger from '@ayanaware/logger';
import { randomBytes } from 'crypto';

const logger = Logger.get();

// A pending transfer is registered in Redis and not only in `wait`, because the public bot serves one
// user's guilds from many processes: running the command in four servers builds four independent
// `wait` entries, sends four captchas and accepts four confirmations that cannot see each other.
// The key holds the newest pending transfer's nonce and CONSUME_PENDING hands it to exactly one
// confirmation; the rest find it gone and do nothing.
const PENDING_KEY = (userId: string) => `credits_pending:${userId}`;
const PENDING_TTL = 20; // seconds — outlives the 15s captcha timeout below
const CONSUME_PENDING = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;


module.exports = async (__: Function, msg: any, result: GuildResult) => {
	if(!msg.member) return;
	if (wait[msg.member.id]) {
		clearTimeout(wait[msg.member.id].timeout);
		let myWait = wait[msg.member.id];
		delete wait[msg.member.id];

		if (myWait.type === 'credits') {
			if (!isNaN(msg.all_args)) {
				if (parseInt(msg.all_args) === parseInt(myWait.captcha)) {
					let gota = myWait;

					try {
						// Exactly one process may act on this pending transfer. Deleting `wait` above stops a
						// second confirmation on THIS process; the nonce stops the copies the user's other
						// servers are holding. A Redis failure throws and the transfer is abandoned, which is
						// the right way to fail on a balance change.
						const consumed = (await redis.eval(CONSUME_PENDING, 1, PENDING_KEY(msg.member.id), gota.nonce)) as number;
						if (consumed === 1) {
							await transferCredits(msg.member.id, gota.to.id, gota.amount, gota.amount2, gota.reason);
							msg.reply(__('credits_trans_done', msg.author.username, gota.amount2, gota.to.mention)).then((newMsg: Message) => {
								AutoDelete.register(msg, newMsg, result.commands['credits']);
							});
							gota.to.user.getDMChannel().then((val: any) => {
										val.createMessage(__('credits_receipt', gota.amount2, msg.author.username, msg.author.id, gota.reason)).catch((_err: any) => {});
							}).catch((_err: any) => {});
						}
					} catch(err) {
						// The balance can have moved between the captcha and the answer, so the database
						// refusing the debit is an expected outcome and not something to swallow silently.
						if (err instanceof TransferError && err.code === 'insufficient') {
							msg.reply?.(__('credits_not_enough', msg.member.username))?.catch?.(() => {});
						} else {
							logger.error(err);
						}
					}
				}
			}
			if (myWait && myWait.msg) myWait.msg.delete();
			msg.delete();

		}
	}

	if (checkAllow(msg, result, undefined, 'credits', undefined, 'utility') === true) {
		try {
			let doc = await databaseService.users.get(msg.member.id, msg.member);
			if (!doc || !doc.id) return;
			if (doc.credits < 0)
				//tg.sendMessage(-237544077,`Bot ${global.botnumber} user minus credits ${doc.credits} __ ${doc.id} __ ${doc.name}`,);
			if (!doc.credits || doc.credits < 0) doc.credits = 0;
			if (doc.blacklist) {
				if (msg.interactionCommand) {
					return msg.reply({
						content: ':x: You have been blacklisted, please contact our support for more info.\ndiscord.gg/probot',
						flags: 64,
					});
				}
				return;
			}

			// SPAM DETECTOR
			if (disableSpams(msg.member.id + 'credits', 20, msg, __, result)) return;
			// END SPAM DETECTOR

			let args = msg.args;
			if (!args[1]) {
				msg.reply(__('credits_balance', msg.member.username, doc.credits)).then((newMsg: any) => {
					AutoDelete.register(msg, newMsg, result.commands['credits']);
				});
				return;
			}
			let member = await msg.channel.guild.getMember(msg.args[1]);
			if (!member || !member.id) {
				msg.embedMessage(__('credits_cant_find', msg.member.username, args[1])).then((newMsg: any) => {
					AutoDelete.register(msg, newMsg, result.commands['credits']);
				});
				return;
			}
			if (member.id === msg.member.id) {
				msg.reply(__('credits_balance', msg.member.username, doc.credits)).then((newMsg: any) => {
					AutoDelete.register(msg, newMsg, result.commands['credits']);
				});
				return;
			}
			let target = await getTargetMember(bot, msg, true);
			if (target && target.bot)
				return msg.reply(__('credits_bots', msg.member.username)).then((newMsg: any) => {
					AutoDelete.register(msg, newMsg, result.commands['credits']);
				});
			let targetdoc;
			if (target) targetdoc = await databaseService.users.get(target.id, target.user);

			if (!target || !targetdoc || !targetdoc.id || targetdoc.blacklist >= 1) {
				msg.embedMessage(__('credits_cant_find', msg.member.username, args[1])).then((newMsg: any) => {
					AutoDelete.register(msg, newMsg, result.commands['credits']);
				});
				return;
			}

			// No amount at all is a balance lookup, not a malformed transfer. On the slash path that is the
			// `amount` option being absent — `comment` or `with_tax` on their own do not make it one.
			const request = resolveTransferRequest(msg);
			if (!request) {
				msg.reply(__('credits_balance_mentions', member.username, targetdoc.credits)).then((newMsg: any) => {
					AutoDelete.register(msg, newMsg, result.commands['credits']);
				});
				return;
			}

			if (Date.now() - msg.member.createdAt < REQUIRED_AGE)
				return msg.reply('⚠️ Transferring credits from new accounts has been temporarily disabled.').then((newMsg: any) => {
					AutoDelete.register(msg, newMsg, result.commands['credits']);
				});
			const parsed = parseTransferAmount(request.amount);
			if (!parsed.ok) {
				msg
					.reply(__('credits_need_transfer', msg.member.username))
					.then((newMsg: any) => {
						AutoDelete.register(msg, newMsg, result.commands['credits']);
					})
					.catch((err: any) => console.warn(err));
				return;
			}

			// with_tax inverts the fee: the recipient is guaranteed exactly what was typed and the sender is
			// charged that plus the tax. Both figures are settled here, once, and carried on the pending
			// transfer — the confirmation never recomputes them, so a fee change mid-flight cannot alter a
			// quoted transfer.
			const withTax = request.withTax;
			const gross = withTax ? grossForNet(parsed.value) : parsed.value;
			const amount = withTax ? parsed.value : netForGross(parsed.value);

			// No cap on the amount — the limit is what the sender holds, checked here and then enforced
			// atomically by the debit. A gross above MAX_CREDITS is unaffordable by definition, since no
			// balance can exceed it, so it is refused as insufficient funds rather than as a bad amount.
			if (gross > MAX_CREDITS || gross > doc.credits) {
				msg
					.reply(__('credits_not_enough', msg.member.username))
					.then((newMsg: any) => {
						AutoDelete.register(msg, newMsg, result.commands['credits']);
					})
					.catch((err: any) => console.warn(err));
				return;
			}

			let captcha = Math.floor(Math.random() * 90000) + 10000;
			const response = await fetch(
				`${config.API_URL}/captcha?code=${captcha}`,
				{ headers: { 'User-Agent': 'BadBot Fetch' } },
			);

			// Registered before the captcha is sent, so a confirmation can never arrive for a transfer
			// Redis has not heard of. A newer transfer overwrites the key — the same last-one-wins rule
			// `wait` already applies within a single process, now applied across all of them.
			const nonce = randomBytes(16).toString('hex');
			await redis.set(PENDING_KEY(msg.member.id), nonce, 'EX', PENDING_TTL);

			msg
				.reply(__('credits_transfer_fees', msg.member.username, gross - amount, amount), {
					file: await response.buffer(),
					name: 'captcha.png',
				})
				.then((newmsg: any) => {
					wait[msg.member.id] = {
						type: 'credits',
						channel: msg.channel.id,
						msg: newmsg,
						to: member,
						amount: gross,
						amount2: amount,
						captcha,
						nonce,
						reason: request.reason || __('credits_no_reason'),
						timeout: setTimeout(() => {
							try {
								wait[msg.member.id].msg.delete();
								delete wait[msg.member.id];
							} catch (e) {}
						}, 1000 * 15),
					};
				});
		} catch (err) {
			logger.error(err);
		}
	}
};
