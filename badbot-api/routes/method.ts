import { Router } from "..";
import { ensureActiveSubscription } from "../_utils/subscriptionGate";
import { getGuilds, getGuildSettings } from "../_utils/guilds";
import { logForDebugging } from "../_utils/utils";
import { prisma } from "../base/prisma";
import { getUsersByIds } from "../_utils/userCache";
import { appendOwned, buyWithCredits, isBadgeSlot } from "../_utils/storePurchase";

Router.set("getMethod", async function(req, res) {
	req.setTimeout(500000); // increase timeout

	if (!req.headers.authorization) return res.status(404).json({ error: "Wrong Authorization" });

	const userIdQuery = await prisma.users_Tokens.findUnique({
		where: {
		  id: req.headers.authorization,
		},
	  });
	if (!userIdQuery) return res.status(401).json({ error: "wrong token" });

	switch (req.params.method) {
		case "bg":
			if (!req.query.store || !(req.query.store === "profile" || req.query.store === "id"))
				return res.status(404).json({ error: "NOT FOUND" });

			const backgrounds = await prisma.background.findMany({
				where: { store: req.query.store, ownerid: null },
				orderBy: { id: "desc" }
			});
			return backgrounds ? res.json(backgrounds) : undefined;
		case "badges":
			const badges = await prisma.badge.findMany({where: {hidden : 0}});
			return res.json(badges);
		case "transactions":
			let page =
				typeof req.query.page === "string" && req.query.page && req.query.page.match(/^[0-9]+$/) !== null
					? Number(req.query.page)
					: 1;

			const allLogsCount = await prisma.transactions.count({
				where: {
				  OR: [
					{ from: userIdQuery.user },
					{ to: userIdQuery.user }
				  ]
				}
			  });

			let pages = Math.ceil(allLogsCount / 20);
			if (pages === 0) pages = 1;
			if (page > pages) page = pages;

			const transactions = await prisma.transactions.findMany({
				where: {
				  OR: [
					{ from: userIdQuery.user },
					{ to: userIdQuery.user },
				  ]
				},
				orderBy: { time: 'desc' },
				skip: (page - 1) * 20,
				take: 20,
			  });
			const userids = [
				...transactions.map((p: { to: string }) => p.to),
				...transactions.map((p: { from: string }) => p.from)
			] as string[];
			const uniq = [...new Set(userids)];
				// uniq.map((id) =>
				// 	db
				// 		.collection("users")
				// 		.findOne({
				// 			_id: id
				// 		})
				// 		.then((u: { _id: string; name: string; discriminator: string; avatar: string }) => {
				// 			return { _id: u._id, name: u.name, discriminator: u.discriminator, avatar: u.avatar };
				// 		})
				// )
				const usersRaw = await getUsersByIds(uniq);
				const users = usersRaw
  				.filter(Boolean)
  					.map(user => ({
    				id: user.id,
    				name: user.name || "unknown",
    				discriminator: user.discriminator?.toString().padStart(4, "0") || "0000",
    				avatar: user.avatar || "https://cdn.discordapp.com/embed/avatars/0.png",
  			}));
			return res.json({ page: page, pages: pages, users: users, transactions });

		default:
			return res.status(404).json({ error: "NOT FOUND" });
		}
	
});

Router.set("getGuildMethod", async function(req, res) {
	if (!req.headers.authorization) return res.status(404).json({ error: "404" });
	if (!req.params.guild_id) return;

	const guilds = await getGuilds(req.headers.authorization);
	if (!Array.isArray(guilds)) return res.json(guilds);

	const userIdQuery = await prisma.users_Tokens.findUnique({
		where: {
		  id: req.headers.authorization,
		},
	  });
	if (!userIdQuery) return { error: "wrong token" };

	const guild = guilds.find((g) => g.id === req.params.guild_id);
	if (!guild) return res.json({ error: "You are not in this guild ;-(" });

	if ((guild.permissions & 8) !== 8) {
		// Audit log: Permission denied
		console.warn(`[AUDIT] Permission denied - User ${userIdQuery.user} attempted to access guild ${req.params.guild_id} without administrator permission`);
		return res.json({ error: "Administrator is required" });
	}

	if (!(await ensureActiveSubscription(req.params.guild_id, res))) return;

	const serverSettings = await getGuildSettings(req.params.guild_id);
	if (serverSettings.botnumber > 1 && typeof serverSettings.modules.anti_raid === "undefined")
		serverSettings.modules.anti_raid = false; // anti raid default disable
	if (
		serverSettings.botnumber > 1 &&
		serverSettings.protection &&
		serverSettings.protection.probot_access === "members" &&
		!(
			guild.owner ||
			(serverSettings.protection.probot_members && serverSettings.protection.probot_members.includes(userIdQuery.user))
		)
	)
		return res.json({ error: "Contact the owner to allow you :-(", strings: ["contact_owner_allow"] });

	let query: any = null;
	switch (req.params.method) {
		case "embeds":
			return res.status(410).json({error: "use /guilds/:id/embeds insted"})
		case "embeds_sent":
			const oneYear = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
			query = await prisma.sentEmbeds.findMany({
				where: {
					guildId: req.params.guild_id,
					embedId: String(req.query.id).padStart(32, "0"),
					date: {
						gt: oneYear
					}
				},
				orderBy: { date: "asc" }
			});

			if (!query.length) {
				query = await prisma.sentEmbeds.findMany({
					where: {
						guildId: req.params.guild_id,
						date: {
							gt: oneYear
						}
					},
					orderBy: { date: "asc" }
				});
			}
			break;
		case "panel_logs":
			let page =
				typeof req.query.page === "string" && req.query.page && req.query.page.match(/^[0-9]+$/) !== null
					? Number(req.query.page)
					: 1;
					const allLogsCount = await prisma.panelLogs.count({
						where: {
						  guild: req.params.guild_id,
						},
					  });
					let pages = Math.ceil(allLogsCount / 20);

			if (pages === 0) pages = 1;
			if (page > pages) page = pages;

			const panel_logs = await prisma.panelLogs.findMany({
				where: {
				  guild: req.params.guild_id,
				},
				orderBy: {
				  time: 'desc',
				},
				skip: page * 20 - 20,
				take: 20,
			  });
			const userids = panel_logs.map((p) => p.user);
			const uniq = [...new Set(userids)];
			const cx = (await prisma.user.findMany({
				where: { id: { in: uniq } },
				select: {
					name: true, avatar: true, discriminator: true, id: true
				}
			}))
			query = { page: page, pages: pages, users: cx, logs: panel_logs };
			break;
	}

	if (!query) return res.status(404).json({ error: "NOT FOUND" });

	if (!Array.isArray(query)) return res.json(query); //TEST

	if (query[0] && Object.keys(query[0]).length === 1) return res.json(query[0][Object.keys(query[0])[0]]);
	return res.json(query);
});

Router.set("postMethod", async function(req, res) {
	if (!req.headers.authorization) return res.status(404).json({ error: "Wrong Authorization" });

	const userIdQuery = await prisma.users_Tokens.findUnique({
		where: {
		  id: req.headers.authorization,
		},
	  });
	if (!userIdQuery) return res.status(404).json({ error: "wrong token" });

	const user = await prisma.user.findUnique({where: {id: userIdQuery.user}});
	if (!user) return;

	if (req.params.method === "buyanduse") {
		logForDebugging(req.body);
		const body = req.body;
		body.Number = Number(body.Number);

		switch (body.type) {
			case "profile":
				const current = body.store === "id" ? "current_id_bg" : "current_bg";
				const bg = await prisma.background.findUnique({
					where: { id: body.Number },
					select: { filename: true, price: true, name: true, ownerid: true }
				});
				if (!bg || bg.ownerid) return res.json({ error: "No valid background found with the provided Number. " });

				logForDebugging("profile buy");
				if (!user.ownedbgs) user.ownedbgs = "1";
				if (user.ownedbgs.split(",").includes(String(body.Number))) {
					logForDebugging("Owned bgs. --------- use");
					const update = await prisma.user.update(
						{where: { id: userIdQuery.user },
						data: {
							[current]: bg.filename,
							[body.store + "_noColor"]: !!body.nocolor
						}}
					);
					if (update) return res.json({ status: "use" });
					return;
				} else {
					logForDebugging("buy this .......");
					logForDebugging([bg.filename, "," + body.Number, bg.price, userIdQuery.user, bg.price]);
					const price = Math.max(0, bg.price || 0);
					const bought = await buyWithCredits(userIdQuery.user, price, (owned) => ({
						[current]: bg.filename,
						// `|| "1"` preserves the previous seeding: background 1 is owned by default, and an
						// empty column must not silently un-own it.
						ownedbgs: appendOwned(owned.ownedbgs || "1", body.Number),
						[body.store + "_noColor"]: !!body.nocolor,
					}));

					if (bought.status === "insufficient") return res.json({ status: 0 });
					if (bought.status === "missing") return res.json({ status: 0 });

					await prisma.transactions.create({
						data: {
						  from: userIdQuery.user,
						  to: "282859044593598464",
						  credits: price,
						  balance: bought.balance,
						  time: new Date(),
						  reason: `Store - background (${bg.name})`,
						  tax: 0,
						  to_balance: 0
						}
					  });

					return res.json({ status: "use" });
				}
				break;
			case "badges":
				// Unbounded, `slots[Selected - 1] = …` builds a sparse array whose join() is a string of
				// that many commas: a five-slot UI, but a crafted Selected of 1e9 turned one authenticated
				// request into an out-of-memory kill on the worker.
				if (!isBadgeSlot(body.Selected)) break;

				const badge = await prisma.badge.findUnique({
					where: { n: body.Number },
					select: { filename: true, price: true, name: true }
				});
				if (!badge) return res.json({ error: "No valid badge found with the `n` provided. " });

				logForDebugging("profile badges ... ");
				const newBadges = (user.current_badge || "").split(",");
				newBadges[body.Selected - 1] = badge.filename;
				if (!user.ownedbadges) user.ownedbadges = "";
				if (user.ownedbadges.split(",").includes(String(body.Number))) {
					logForDebugging("Owned badges.. --------- use");
					const update = await prisma.user.updateMany(
							{where : { id: userIdQuery.user },
							data: {  current_badge: newBadges.join(",") } 
					}
						);
					if (update.count) return res.json({ status: "use" });
				} else {
					logForDebugging("buy this .......");
					logForDebugging([badge.filename, "," + body.Number, badge.price, userIdQuery.user, badge.price]);

					const badgePrice = Math.max(0, badge.price || 0);
					// current_badge is rebuilt from the row read inside the transaction, not from the copy
					// loaded at the top of the request: two slots equipped at once used to resolve to
					// whichever handler wrote last, silently discarding the other.
					const boughtBadge = await buyWithCredits(userIdQuery.user, badgePrice, (owned) => {
						const slots = (owned.current_badge || "").split(",");
						slots[body.Selected - 1] = badge.filename;
						return {
							current_badge: slots.join(","),
							ownedbadges: appendOwned(owned.ownedbadges, body.Number),
						};
					});

					if (boughtBadge.status === "insufficient") return res.json({ error: true });
					if (boughtBadge.status === "missing") return res.json({ error: true });

					await prisma.transactions.create({
						data: {
							from: userIdQuery.user,
							to: "282859044593598464",
							credits: badgePrice,
							balance: boughtBadge.balance,
							time: new Date(),
							reason: `Store - badge bought (${badge.name})`,
							to_balance: 0
						},
					  });

					return res.json({ status: "use" });
				}
				break;
			case "delete_badge":
				if (!isBadgeSlot(body.Selected)) break;

				const leftovers = user.current_badge?.split(",");
				if(!leftovers) return;
				leftovers.splice(body.Selected - 1, 1);

				const update = await prisma.user.update(
					{where: { id: userIdQuery.user },
					data: {  
						current_badge: leftovers.join(",")
					}}
				);
				if (update) return res.json({ status: "done" });
				break;
		}

		return res.json({ status: "success" });
	}
	return res.status(404).json({ status: "unknown method" });
});
