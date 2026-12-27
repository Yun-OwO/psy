const CLOUD_URL = "https://psy.rngoodday.dpdns.org/backup";

const app = new Vue({
	el: "#app",
	data: {
		name: "",
		salt: "",
		pwd: "",
		data: "",
		sign: ["~", "!", "@", "#", "%", "&", "*", "?", "-", "_", ":", ";", "/"],
		db: null,
		successed: {
			db: false, // 数据库状态
			get: false, // 获取数据状态
			save: false, // 保存数据状态
			hash: false, // 哈希计算状态
			cloud: false,
		},
		needRandomSalt: false,
		cloudSyncEnabled: false,
		loading: false,
		isSettingsOpen: false,
		names: DEFAULT_APP_NAMES,
		namesOpen: false,
		activeSuggestion: -1,
		user: "",
		dialog: {
			show: false,
			type: "alert",
			title: "提示",
			message: "",
			value: "",
			placeholder: "",
			okText: "确定",
			cancelText: "取消",
			resolver: null,
		},
	},
	created() {
		try {
			this.names = JSON.parse(
				localStorage.NAMES || JSON.stringify(DEFAULT_APP_NAMES),
			);
			if (!Array.isArray(this.names)) this.names = [];
		} catch (e) {
			console.warn("读取本地名称失败:", e);
			this.names = [];
		}
		this.initDb();
	},
	mounted() {
		window.addEventListener("keydown", this.onKeydown);
	},
	beforeDestroy() {
		window.removeEventListener("keydown", this.onKeydown);
	},
	computed: {
		// 输入名称时按子串联想已有平台
		filteredNames() {
			const q = (this.name || "").toLowerCase().trim();
			if (!q) return this.names;
			return this.names.filter((item) => item.toLowerCase().includes(q));
		},
	},
	methods: {
		// ---------- 自定义对话框，替代原生 alert / confirm / prompt ----------
		showDialog(options) {
			return new Promise((resolve) => {
				this.dialog = {
					show: true,
					type: options.type || "alert",
					title: options.title || "提示",
					message: options.message || "",
					value: options.value || "",
					placeholder: options.placeholder || "",
					okText: options.okText || "确定",
					cancelText: options.cancelText || "取消",
					resolver: resolve,
				};
				this.$nextTick(() => {
					const input = this.$refs.dialogInput;
					if (input) input.focus();
				});
			});
		},
		showAlert(message, title = "提示") {
			return this.showDialog({ type: "alert", title, message });
		},
		showConfirm(message, title = "确认") {
			return this.showDialog({ type: "confirm", title, message });
		},
		showPrompt(message, title = "输入", value = "", placeholder = "") {
			return this.showDialog({
				type: "prompt",
				title,
				message,
				value,
				placeholder,
			});
		},
		closeDialog(result) {
			if (!this.dialog.show) return;
			const resolve = this.dialog.resolver;
			this.dialog.show = false;
			this.dialog.resolver = null;
			if (resolve) resolve(result);
		},
		onKeydown(event) {
			if (!this.dialog.show) return;
			if (event.key === "Escape") {
				this.closeDialog(null);
			} else if (event.key === "Enter" && this.dialog.type !== "prompt") {
				// prompt 的输入框自己处理回车，这里只处理 alert / confirm
				event.preventDefault();
				this.closeDialog(true);
			}
		},

		async sync() {
			const id = localStorage.CLOUD_ID;
			if (!this.cloudSyncEnabled || !id) {
				this.setSuccessed("cloud", false);
				this.user = "";
				return;
			}
			this.user = "已登录";
			this.setSuccessed("cloud", false);
			const headers = { "Content-Type": "application/json" };

			try {
				const getRes = await axios({
					url: CLOUD_URL,
					method: "POST",
					headers: headers,
					data: { id: id, action: "get" },
				});
				const remote = getRes.data;
				const remoteNames =
					remote && Array.isArray(remote.name)
						? remote.name.filter(
								(n) => typeof n === "string" && n.length > 0,
							)
						: [];
				this.names = merge(this.names, remoteNames);
				localStorage.NAMES = JSON.stringify(this.names);
				console.log("云端获取成功", remote);
			} catch (e) {
				console.warn("云端获取失败（保留本地名称）:", e);
			}

			// 只有备份真正写入才算同步成功，避免失败时误报 ✓
			this.setSuccessed("cloud", await this.pushNames());
		},

		// 仅把当前名称列表写入云端（不拉取，避免覆盖刚编辑的结果）
		async pushNames() {
			if (!this.cloudSyncEnabled || !localStorage.CLOUD_ID) return false;
			try {
				const res = await axios({
					url: CLOUD_URL,
					method: "POST",
					headers: { "Content-Type": "application/json" },
					data: {
						id: localStorage.CLOUD_ID,
						action: "save",
						name: this.names,
					},
				});
				console.log("云端保存成功", res.data);
				return true;
			} catch (e) {
				console.error("云端保存失败:", e);
				return false;
			}
		},

		// 本地保存名称列表，并在开启云同步时推送
		async persistNames() {
			localStorage.NAMES = JSON.stringify(this.names);
			if (!this.cloudSyncEnabled || !localStorage.CLOUD_ID) return;
			this.setSuccessed("cloud", await this.pushNames());
		},

		// 初始化数据库
		initDb() {
			this.setSuccessed("db", false);
			let req = indexedDB.open("psy", 4); // 版本升级，支持存储随机盐

			req.onsuccess = async (event) => {
				this.db = event.target.result;
				this.setSuccessed("db", true);
				console.log("数据库初始化成功");
				await this.loadSettings();
				// 仅在用户主动开启后才连接云端，不再默认上传
				if (this.cloudSyncEnabled && localStorage.CLOUD_ID) {
					await this.sync();
				}
			};

			req.onerror = (event) => {
				console.error("数据库初始化失败:", event.target.error);
				this.setSuccessed("db", false);
			};

			req.onupgradeneeded = (event) => {
				this.db = event.target.result;

				// 升级数据库，添加存储随机盐的能力
				if (!this.db.objectStoreNames.contains("psys")) {
					const objectStore = this.db.createObjectStore("psys", {
						keyPath: "name",
					});
					console.log("创建对象存储");
				}

				// 创建存储设置的单独对象存储
				if (!this.db.objectStoreNames.contains("settings")) {
					this.db.createObjectStore("settings", {
						keyPath: "key",
					});
					console.log("创建设置存储");
				}
			};
		},

		// 统一设置成功状态
		setSuccessed(type, value) {
			this.$set(this.successed, type, value);
		},

		async toggleRandomSalt() {
			const next = !this.needRandomSalt;
			try {
				await this.saveSetting("needRandomSalt", next);
				this.needRandomSalt = next;
			} catch (e) {
				await this.showAlert("保存设置失败：" + e.message, "设置");
			}
		},

		async toggleCloudSync() {
			if (this.loading) return;

			if (this.cloudSyncEnabled) {
				const ok = await this.showConfirm(
					"关闭后将不再上传站点名称。是否继续？",
					"关闭云同步",
				);
				if (!ok) return;
				this.cloudSyncEnabled = false;
				this.user = "";
				this.setSuccessed("cloud", false);
				try {
					await this.saveSetting("cloudSyncEnabled", false);
				} catch (e) {
					console.warn("保存云同步设置失败:", e);
				}
				return;
			}

			const phone = await this.showPrompt(
				"请输入您的电话号码，用于生成云端备份标识。号码本身不会上传，仅本地保存其哈希。",
				"云同步登录",
				"",
				"电话号码",
			);
			if (phone === null) return;
			const trimmed = String(phone).trim();
			if (!trimmed) {
				await this.showAlert("电话号码不能为空", "登录失败");
				return;
			}

			this.loading = true;
			try {
				const id = await hash(trimmed);
				localStorage.CLOUD_ID = id;
				localStorage.removeItem("USER"); // 清理旧版本明文手机号
				this.cloudSyncEnabled = true;
				await this.saveSetting("cloudSyncEnabled", true);
				await this.sync();
			} catch (e) {
				console.error("云同步登录失败:", e);
				await this.showAlert("云同步登录失败：" + e.message, "登录失败");
			} finally {
				this.loading = false;
			}
		},

		// ---------- 平台名称联想 / 重命名 / 删除 ----------
		onNameBlur() {
			// 给下拉里的按钮留出点击时间
			setTimeout(() => {
				this.namesOpen = false;
				this.activeSuggestion = -1;
			}, 150);
		},
		onNameEnter() {
			if (
				this.activeSuggestion >= 0 &&
				this.activeSuggestion < this.filteredNames.length
			) {
				this.selectName(this.filteredNames[this.activeSuggestion]);
			} else {
				this.generatePassword();
			}
		},
		moveSuggestion(step) {
			const total = this.filteredNames.length;
			if (!total) return;
			this.activeSuggestion =
				(this.activeSuggestion + step + total) % total;
		},
		selectName(item) {
			this.name = item;
			this.namesOpen = false;
			this.activeSuggestion = -1;
		},
		async renameName(oldName) {
			const answer = await this.showPrompt(
				"输入新的平台名称：",
				"重命名平台",
				oldName,
				"新名称",
			);
			if (answer === null) return;
			const next = String(answer).toLowerCase().trim();
			if (!next) {
				await this.showAlert("名称不能为空", "重命名失败");
				return;
			}
			if (next === String(oldName).toLowerCase()) return;
			if (this.names.some((n) => n.toLowerCase() === next)) {
				await this.showAlert("该平台名称已存在", "重命名失败");
				return;
			}

			const index = this.names.indexOf(oldName);
			if (index < 0) return;
			this.names.splice(index, 1, next);

			try {
				// 保留原始派生名作为别名：重命名只改显示名，不改变生成的密码
				const base = (await this.getSetting("alias_" + oldName, null)) || oldName;
				await this.saveSetting("alias_" + next, base);
				await this.deleteSetting("alias_" + oldName);
			} catch (e) {
				console.error("保存名称别名失败:", e);
				await this.showAlert("保存名称别名失败：" + e.message, "重命名失败");
			}

			if (this.name.toLowerCase().trim() === oldName) this.name = next;
			await this.persistNames();
			this.activeSuggestion = -1;
		},
		async deleteName(name) {
			const ok = await this.showConfirm(
				`确定删除平台「${name}」吗？\n其本地随机盐和密码指纹会一并删除，此操作不可撤销。`,
				"删除平台",
			);
			if (!ok) return;

			const index = this.names.indexOf(name);
			if (index < 0) return;
			this.names.splice(index, 1);

			try {
				// 别名指向真正的派生名，随机盐/指纹/别名本身都要清掉
				const base = (await this.getSetting("alias_" + name, null)) || name;
				await this.deletePsy(base);
				await this.deleteSetting("verify_" + base);
				await this.deleteSetting("alias_" + name);
			} catch (e) {
				console.error("删除平台数据失败:", e);
			}

			if (this.name.toLowerCase().trim() === name) {
				this.name = "";
				this.salt = "";
				this.pwd = "";
				this.data = "";
			}
			await this.persistNames();
			this.activeSuggestion = -1;
		},
		async deletePsy(name) {
			if (!this.db) await this.waitForDb();
			return new Promise((resolve, reject) => {
				try {
					const request = this.db
						.transaction(["psys"], "readwrite")
						.objectStore("psys")
						.delete(name);
					request.onsuccess = () => resolve();
					request.onerror = () => reject(request.error);
				} catch (e) {
					reject(e);
				}
			});
		},
		async deleteSetting(key) {
			if (!this.db) await this.waitForDb();
			return new Promise((resolve, reject) => {
				try {
					const request = this.db
						.transaction(["settings"], "readwrite")
						.objectStore("settings")
						.delete(key);
					request.onsuccess = () => resolve();
					request.onerror = () => reject(request.error);
				} catch (e) {
					reject(e);
				}
			});
		},

		// 获取设置项
		async getSetting(key, defaultValue = null) {
			if (!this.db) {
				await this.waitForDb();
			}

			return new Promise((resolve, reject) => {
				try {
					const transaction = this.db.transaction(
						["settings"],
						"readonly",
					);
					const objectStore = transaction.objectStore("settings");
					const request = objectStore.get(key);

					request.onsuccess = (event) => {
						this.setSuccessed("get", true);
						resolve(
							event.target.result
								? event.target.result.value
								: defaultValue,
						);
					};

					request.onerror = (event) => {
						this.setSuccessed("get", false);
						resolve(defaultValue);
					};
				} catch (e) {
					console.error("获取设置失败:", e);
					resolve(defaultValue);
				}
			});
		},

		// 保存设置项
		async saveSetting(key, value) {
			if (!this.db) {
				await this.waitForDb();
			}

			return new Promise((resolve, reject) => {
				this.setSuccessed("save", false);

				try {
					const transaction = this.db.transaction(
						["settings"],
						"readwrite",
					);
					const objectStore = transaction.objectStore("settings");
					const request = objectStore.put({
						key: key,
						value: value,
						updated: new Date().toISOString(),
					});

					request.onsuccess = () => {
						this.setSuccessed("save", true);
						resolve();
					};

					request.onerror = (event) => {
						console.error("保存设置失败:", event.target.error);
						this.setSuccessed("save", false);
						reject(event.target.error);
					};
				} catch (e) {
					console.error("保存设置异常:", e);
					this.setSuccessed("save", false);
					reject(e);
				}
			});
		},

		// 等待数据库就绪
		async waitForDb() {
			if (this.db) return;

			return new Promise((resolve) => {
				const checkDb = () => {
					if (this.db && this.successed.db) {
						resolve();
					} else {
						setTimeout(checkDb, 100);
					}
				};
				checkDb();
			});
		},

		// 保存站点数据
		async addPsy(psy) {
			if (!this.db) {
				await this.waitForDb();
			}

			return new Promise((resolve, reject) => {
				this.setSuccessed("save", false);
				try {
					const transaction = this.db.transaction(
						["psys"],
						"readwrite",
					);
					const objectStore = transaction.objectStore("psys");

					// 清理数据，只保存必要的字段
					const cleanPsy = {
						name: psy.name,
						key: psy.key, // 这是pepper
						created: psy.created || new Date().toISOString(),
						updated: new Date().toISOString(),
					};

					const request = objectStore.put(cleanPsy);

					request.onsuccess = () => {
						this.setSuccessed("save", true);
						resolve();
					};

					request.onerror = (event) => {
						console.error("保存数据失败:", event.target.error);
						this.setSuccessed("save", false);
						reject(event.target.error);
					};
				} catch (error) {
					console.error("保存数据异常:", error);
					this.setSuccessed("save", false);
					reject(error);
				}
			});
		},

		// 获取站点数据
		async getPsy(name) {
			if (!this.db) {
				await this.waitForDb();
			}

			return new Promise((resolve, reject) => {
				this.setSuccessed("get", false);
				try {
					const transaction = this.db.transaction(
						["psys"],
						"readonly",
					);
					const objectStore = transaction.objectStore("psys");
					const request = objectStore.get(name);

					request.onsuccess = (event) => {
						this.setSuccessed("get", true);
						resolve(event.target.result);
					};

					request.onerror = (event) => {
						this.setSuccessed("get", false);
						resolve(null); // 查询失败返回null而不是reject
					};
				} catch (e) {
					console.error("查询数据异常:", e);
					this.setSuccessed("get", false);
					resolve(null);
				}
			});
		},

		// 生成密码（改名以避免与 lib.js 的全局 hash() 混淆）
		async generatePassword() {
			if (this.loading) return;

			this.loading = true;
			this.setSuccessed("hash", false);

			try {
				const displayName = this.name.toLowerCase().trim();
				if (!displayName) {
					this.pwd = "请输入名称";
					return;
				}
				if (!this.names.includes(displayName)) {
					this.names.push(displayName);
					await this.persistNames();
				}
				// 重命名后的平台沿用原始派生名，保证密码不变
				const name =
					(await this.getSetting("alias_" + displayName, null)) ||
					displayName;
				const splited = split(name);

				// 获取或生成 pepper
				let pepperKey = "";

				if (this.needRandomSalt) {
					let pepper = await this.getPsy(name);
					if (pepper && pepper.key) {
						pepperKey = pepper.key;
					} else {
						pepperKey = secure();
						try {
							await this.addPsy({
								name: name,
								key: pepperKey,
								created: new Date().toISOString(),
							});
						} catch (error) {
							console.warn("保存pepper失败:", error);
						}
					}
				}

				splited.push(pepperKey);

				while (splited.length < 3) {
					splited.push("");
				}

				this.data =
					this.sign[name.length % this.sign.length] +
					splited[0] +
					(this.salt || "") +
					splited[1] +
					splited[2];

				console.log("生成数据:", {
					符号: this.sign[name.length % this.sign.length],
					用户名前部: splited[0],
					用户盐: this.salt || "(空)",
					用户名后部: splited[1],
					pepper: splited[2].substring(0, 8) + "...",
				});

				const hashed = await hash(this.data, this.data);

				// verify：按名称记录“生成密码”的指纹。若与上次不同，
				// 很可能是名称 / 调味剂 / 随机盐输错，提醒用户确认而不是静默覆盖。
				const fingerprint = await hash(hashed, hashed);
				const verifyKey = "verify_" + name;
				const previous = await this.getSetting(verifyKey, null);
				if (previous && previous !== fingerprint) {
					const ok = await this.showConfirm(
						"本次生成的密码与上次记录不同，请检查名称、调味剂和随机盐是否输入正确。\n\n是否使用新密码并更新记录？",
						"密码不一致",
					);
					if (!ok) return;
				}
				try {
					await this.saveSetting(verifyKey, fingerprint);
				} catch (error) {
					console.warn("保存密码指纹失败:", error);
				}

				this.pwd = hashed;
				this.setSuccessed("hash", true);
			} catch (error) {
				console.error("生成密码失败:", error);
				this.pwd = "错误: " + error.message;
				this.setSuccessed("hash", false);
			} finally {
				this.loading = false;
			}
		},

		reset() {
			this.name = "";
			this.salt = "";
			this.pwd = "";
			this.data = "";
			this.names = [];
			this.namesOpen = false;
			this.activeSuggestion = -1;

			for (let key in this.successed) {
				this.setSuccessed(key, false);
			}
			this.setSuccessed("db", this.db ? true : false);
		},

		isAllSuccessful() {
			const states = Object.values(this.successed);
			return states.every((state) => state === true);
		},

		openSettings() {
			this.isSettingsOpen = !this.isSettingsOpen;
			if (this.isSettingsOpen) this.loadSettings();
		},

		async loadSettings() {
			try {
				const [savedNeedRandomSalt, savedCloudSync] = await Promise.all([
					this.getSetting("needRandomSalt", false),
					this.getSetting("cloudSyncEnabled", false),
				]);
				this.needRandomSalt = !!savedNeedRandomSalt;
				this.cloudSyncEnabled = !!savedCloudSync;
				this.user =
					this.cloudSyncEnabled && localStorage.CLOUD_ID
						? "已登录"
						: "";
				console.log("加载设置:", {
					随机盐: this.needRandomSalt,
					云同步: this.cloudSyncEnabled,
				});
			} catch (error) {
				console.error("加载设置失败:", error);
			}
		},

		// 清除所有数据
		async clearAllData() {
			const ok = await this.showConfirm(
				"确定要清除所有数据吗？这将删除所有已保存的站点信息、密码指纹和设置，且不可撤销。",
				"清除所有数据",
			);
			if (!ok) return;

			try {
				if (!this.db) {
					await this.waitForDb();
				}

				await this.clearObjectStore("psys");
				await this.clearObjectStore("settings");
				localStorage.clear();

				this.needRandomSalt = false;
				this.cloudSyncEnabled = false;
				this.user = "";
				this.reset();
				this.setSuccessed("cloud", false);

				await this.showAlert("数据已清除", "完成");
			} catch (error) {
				console.error("清除数据失败:", error);
				await this.showAlert("清除数据失败: " + error.message, "错误");
			}
		},

		// 清除对象存储
		async clearObjectStore(storeName) {
			return new Promise((resolve, reject) => {
				try {
					const transaction = this.db.transaction(
						[storeName],
						"readwrite",
					);
					const objectStore = transaction.objectStore(storeName);
					const request = objectStore.clear();

					request.onsuccess = () => {
						resolve();
					};

					request.onerror = (event) => {
						reject(event.target.error);
					};
				} catch (error) {
					reject(error);
				}
			});
		},

		// 导出数据
		async exportData() {
			try {
				if (!this.db) {
					await this.waitForDb();
				}

				// 获取所有站点数据
				const sites = await this.getAllSites();

				// 获取所有设置
				const settings = await this.getAllSettings();

				const payload = {
					version: 1,
					exportDate: new Date().toISOString(),
					sites: sites,
					settings: settings,
					names: this.names,
					appInfo: {
						name: "PSY Password Manager",
						needRandomSalt: this.needRandomSalt,
						cloudSyncEnabled: this.cloudSyncEnabled,
					},
				};

				// 创建JSON字符串
				const jsonString = JSON.stringify(payload, null, 2);

				// 创建下载
				const blob = new Blob([jsonString], {
					type: "application/json",
				});
				const url = URL.createObjectURL(blob);
				const a = document.createElement("a");
				a.href = url;
				a.download = `psy-backup-${new Date().toISOString().split("T")[0]}.json`;
				document.body.appendChild(a);
				a.click();
				document.body.removeChild(a);
				URL.revokeObjectURL(url);

				console.log("数据已导出");
			} catch (error) {
				console.error("导出数据失败:", error);
				await this.showAlert("导出数据失败: " + error.message, "错误");
			}
		},

		async importData() {
			const fileInput = document.createElement("input");
			fileInput.type = "file";
			fileInput.accept = ".json,application/json";
			fileInput.style.display = "none";
			document.body.appendChild(fileInput);
			const MAX_SIZE = 5 * 1024 * 1024;

			try {
				// 1. 等待用户选择文件
				const file = await new Promise((resolve, reject) => {
					fileInput.onchange = (event) => {
						const picked = event.target.files[0];
						if (!picked) reject(new Error("未选择文件"));
						else resolve(picked);
					};
					fileInput.onerror = reject;
					fileInput.click();
				});

				// 2. 先限制大小，再读取内容
				if (file.size > MAX_SIZE) {
					await this.showAlert(
						"备份文件超过 5 MB，已拒绝导入。",
						"导入失败",
					);
					return;
				}
				const fileContent = await new Promise((resolve, reject) => {
					const reader = new FileReader();
					reader.onload = (event) => resolve(event.target.result);
					reader.onerror = reject;
					reader.readAsText(file);
				});

				// 3. 完整解析并校验，之后再询问是否覆盖，最后才写库
				let payload;
				try {
					payload = JSON.parse(fileContent);
				} catch (error) {
					await this.showAlert(
						"文件不是有效的 JSON： " + error.message,
						"导入失败",
					);
					return;
				}
				if (!this.validateImportData(payload)) {
					await this.showAlert(
						"导入文件格式不正确或内容不完整，请确认使用本应用导出的备份。",
						"导入失败",
					);
					return;
				}

				const ok = await this.showConfirm(
					"警告：导入数据将覆盖现有的所有数据，此操作不可撤销。是否继续？",
					"确认导入",
				);
				if (!ok) return;

				await this.executeImport(payload);
				await this.showAlert("数据导入成功", "导入完成");
				location.reload();
			} catch (error) {
				console.error("导入数据失败:", error);
				await this.showAlert("导入数据失败: " + error.message, "导入失败");
			} finally {
				if (fileInput.parentNode) {
					document.body.removeChild(fileInput);
				}
			}
		},

		// 验证导入数据格式：必须是本应用导出的完整结构
		validateImportData(data) {
			if (!data || typeof data !== "object" || Array.isArray(data)) return false;
			if (!data.appInfo || data.appInfo.name !== "PSY Password Manager") {
				return false;
			}
			if (
				!Array.isArray(data.sites) ||
				!Array.isArray(data.settings) ||
				!Array.isArray(data.names)
			) {
				return false;
			}
			const LIMIT = 10000;
			if (
				data.sites.length > LIMIT ||
				data.settings.length > LIMIT ||
				data.names.length > LIMIT
			) {
				return false;
			}
			for (const site of data.sites) {
				if (
					!site ||
					typeof site !== "object" ||
					typeof site.name !== "string" ||
					!site.name ||
					typeof site.key !== "string"
				) {
					return false;
				}
			}
			for (const setting of data.settings) {
				if (
					!setting ||
					typeof setting !== "object" ||
					typeof setting.key !== "string" ||
					!setting.key
				) {
					return false;
				}
			}
			for (const name of data.names) {
				if (typeof name !== "string") return false;
			}
			return true;
		},

		// 执行实际导入操作：清库与写入放在同一个事务中，失败时整体回滚
		async executeImport(data) {
			if (!this.db) {
				await this.waitForDb();
			}

			return new Promise((resolve, reject) => {
				let tx;
				try {
					tx = this.db.transaction(["psys", "settings"], "readwrite");
					const sites = tx.objectStore("psys");
					const settings = tx.objectStore("settings");

					sites.clear();
					for (const site of data.sites) {
						sites.put({
							name: site.name,
							key: site.key,
							created: site.created || new Date().toISOString(),
							updated: new Date().toISOString(),
						});
					}

					settings.clear();
					for (const setting of data.settings) {
						settings.put({
							key: setting.key,
							value: setting.value,
							updated: new Date().toISOString(),
						});
					}
				} catch (error) {
					reject(error);
					return;
				}

				tx.oncomplete = () => {
					localStorage.NAMES = JSON.stringify(data.names);
					this.names = data.names;
					const saltSetting = data.settings.find(
						(s) => s.key === "needRandomSalt",
					);
					const cloudSetting = data.settings.find(
						(s) => s.key === "cloudSyncEnabled",
					);
					if (saltSetting) this.needRandomSalt = !!saltSetting.value;
					if (cloudSetting) this.cloudSyncEnabled = !!cloudSetting.value;
					this.user =
						this.cloudSyncEnabled && localStorage.CLOUD_ID
							? "已登录"
							: "";
					console.log("导入完成:", {
						站点数量: data.sites.length,
						设置数量: data.settings.length,
					});
					resolve();
				};
				tx.onerror = () => reject(tx.error || new Error("导入事务失败"));
				tx.onabort = () => reject(tx.error || new Error("导入事务被中止"));
			});
		},

		// 获取所有站点
		async getAllSites() {
			if (!this.db) {
				await this.waitForDb();
			}

			return new Promise((resolve, reject) => {
				try {
					const transaction = this.db.transaction(
						["psys"],
						"readonly",
					);
					const objectStore = transaction.objectStore("psys");
					const request = objectStore.getAll();

					request.onsuccess = (event) => {
						resolve(event.target.result || []);
					};

					request.onerror = (event) => {
						reject(event.target.error);
					};
				} catch (error) {
					reject(error);
				}
			});
		},

		// 获取所有设置
		async getAllSettings() {
			if (!this.db) {
				await this.waitForDb();
			}

			return new Promise((resolve, reject) => {
				try {
					const transaction = this.db.transaction(
						["settings"],
						"readonly",
					);
					const objectStore = transaction.objectStore("settings");
					const request = objectStore.getAll();

					request.onsuccess = (event) => {
						resolve(event.target.result || []);
					};

					request.onerror = (event) => {
						reject(event.target.error);
					};
				} catch (error) {
					reject(error);
				}
			});
		},
		async copy() {
			const text = document.querySelector("textarea");
			if (!text || !text.value) return;
			try {
				await navigator.clipboard.writeText(text.value);
				this.pwd = "";
			} catch (error) {
				// 旧浏览器 / 非安全上下文下的降级方案
				text.select();
				if (document.execCommand("cut")) {
					this.pwd = "";
				} else {
					await this.showAlert("复制失败，请手动复制", "提示");
				}
			}
		},
	},
});
