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
            cloud: false
        },
        needRandomSalt: false,
        loading: false,
        isSettingsOpen: false,
        names: DEFAULT_APP_NAMES,
        user: ""
    },
    created() {
        this.initDb();
        this.names = JSON.parse(
            localStorage.NAMES || JSON.stringify(DEFAULT_APP_NAMES)
        );
    },
    methods: {
        async sync() {
            this.user = localStorage.USER;
            while (!this.user) {
                this.user = prompt("您尚未登录账号，请输入您的电话号码：");
                localStorage.USER = this.user;
            }
            this.setSuccessed("cloud", false);
            console.log("正在获取数据…");
            const headers = {
                "Content-Type": "application/json"
            };
            const url = "https://psy.rngoodday.dpdns.org/backup";
            try {
                const getRes = await axios({
                    url: url,
                    method: "POST",
                    headers: headers,
                    data: {
                        id: await hash(this.user),
                        action: "get"
                    }
                });
                const getData = getRes.data;
                console.log("获取成功！", getData);
                this.names = merge(this.names, getData.name);
            } catch (e) {
                console.log(e);
            }

            try {
                const saveRes = await axios({
                    url: url,
                    method: "POST",
                    headers: headers,
                    data: {
                        id: await hash(this.user),
                        action: "save",
                        name: this.names
                    }
                });
                const saveData = saveRes.data;
                console.log("保存成功！", saveData);
            } catch (e) {
                console.log(e);
            }

            this.setSuccessed("cloud", true);
        },

        // 初始化数据库
        initDb() {
            this.setSuccessed("db", false);
            let req = indexedDB.open("psy", 4); // 版本升级，支持存储随机盐

            req.onsuccess = event => {
                this.db = event.target.result;
                this.setSuccessed("db", true);
                console.log("数据库初始化成功");
                this.sync();
            };

            req.onerror = event => {
                console.error("数据库初始化失败:", event.target.error);
                this.setSuccessed("db", false);
            };

            req.onupgradeneeded = event => {
                this.db = event.target.result;

                // 升级数据库，添加存储随机盐的能力
                if (!this.db.objectStoreNames.contains("psys")) {
                    const objectStore = this.db.createObjectStore("psys", {
                        keyPath: "name"
                    });
                    console.log("创建对象存储");
                }

                // 创建存储设置的单独对象存储
                if (!this.db.objectStoreNames.contains("settings")) {
                    this.db.createObjectStore("settings", {
                        keyPath: "key"
                    });
                    console.log("创建设置存储");
                }
            };
            this.loadSettings();
        },

        // 统一设置成功状态
        setSuccessed(type, value) {
            this.$set(this.successed, type, value);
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
                        "readonly"
                    );
                    const objectStore = transaction.objectStore("settings");
                    const request = objectStore.get(key);

                    request.onsuccess = event => {
                        this.setSuccessed("get", true);
                        resolve(
                            event.target.result
                                ? event.target.result.value
                                : defaultValue
                        );
                    };

                    request.onerror = event => {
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
                        "readwrite"
                    );
                    const objectStore = transaction.objectStore("settings");
                    const request = objectStore.put({
                        key: key,
                        value: value,
                        updated: new Date().toISOString()
                    });

                    request.onsuccess = () => {
                        this.setSuccessed("save", true);
                        resolve();
                    };

                    request.onerror = event => {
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

            return new Promise(resolve => {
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
                        "readwrite"
                    );
                    const objectStore = transaction.objectStore("psys");

                    // 清理数据，只保存必要的字段
                    const cleanPsy = {
                        name: psy.name,
                        key: psy.key, // 这是pepper
                        created: psy.created || new Date().toISOString(),
                        updated: new Date().toISOString()
                    };

                    const request = objectStore.put(cleanPsy);

                    request.onsuccess = () => {
                        this.setSuccessed("save", true);
                        resolve();
                    };

                    request.onerror = event => {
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
                        "readonly"
                    );
                    const objectStore = transaction.objectStore("psys");
                    const request = objectStore.get(name);

                    request.onsuccess = event => {
                        this.setSuccessed("get", true);
                        resolve(event.target.result);
                    };

                    request.onerror = event => {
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

        // 主哈希函数
        async hash() {
            if (this.loading) return;

            this.loading = true;
            this.setSuccessed("hash", false);

            try {
                const name = this.name.toLowerCase().trim();
                if (!name) {
                    this.pwd = "请输入名称";
                    return;
                }
                if (!this.names.includes(name)) this.names.push(name);
                localStorage.NAMES = JSON.stringify(this.names);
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
                                created: new Date().toISOString()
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
                    pepper: splited[2].substring(0, 8) + "..."
                });

                this.setSuccessed("hash", false);
                const hashed = await hash(this.data, this.data);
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

            for (let key in this.successed) {
                this.setSuccessed(key, false);
            }
            this.setSuccessed("db", this.db ? true : false);
        },

        isAllSuccessful() {
            const states = Object.values(this.successed);
            return states.every(state => state === true);
        },

        openSettings() {
            this.isSettingsOpen = !this.isSettingsOpen;
            if (this.isSettingsOpen) this.loadSettings();
        },

        async loadSettings() {
            try {
                const savedNeedRandomSalt = await this.getSetting(
                    "needRandomSalt",
                    false
                );
                this.needRandomSalt = savedNeedRandomSalt;
                console.log("加载设置: needRandomSalt =", this.needRandomSalt);
            } catch (error) {
                console.error("加载设置失败:", error);
            }
        },

        // 清除所有数据
        async clearAllData() {
            if (
                !confirm(
                    "确定要清除所有数据吗？这将删除所有已保存的站点信息和设置。此操作不可撤销。"
                )
            ) {
                return;
            }

            try {
                if (!this.db) {
                    await this.waitForDb();
                }

                // 清除 psys 表
                await this.clearObjectStore("psys");

                // 清除 settings 表
                await this.clearObjectStore("settings");
                localStorage.clear();

                // 重置内存中的状态
                this.needRandomSalt = false;
                this.reset();

                alert("数据已清除");
                console.log("所有数据已清除");
            } catch (error) {
                console.error("清除数据失败:", error);
                alert("清除数据失败: " + error.message);
            }
        },

        // 清除对象存储
        async clearObjectStore(storeName) {
            return new Promise((resolve, reject) => {
                try {
                    const transaction = this.db.transaction(
                        [storeName],
                        "readwrite"
                    );
                    const objectStore = transaction.objectStore(storeName);
                    const request = objectStore.clear();

                    request.onsuccess = () => {
                        resolve();
                    };

                    request.onerror = event => {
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

                const exportData = {
                    version: 1,
                    exportDate: new Date().toISOString(),
                    sites: sites,
                    settings: settings,
                    names: this.names,
                    appInfo: {
                        name: "PSY Password Manager",
                        needRandomSalt: this.needRandomSalt
                    }
                };

                // 创建JSON字符串
                const jsonString = JSON.stringify(exportData, null, 2);

                // 创建下载
                const blob = new Blob([jsonString], {
                    type: "application/json"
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
                alert("导出数据失败: " + error.message);
            }
        },

        async importData() {
            try {
                // 1. 创建文件输入元素
                const fileInput = document.createElement("input");
                fileInput.type = "file";
                fileInput.accept = ".json,application/json";
                fileInput.style.display = "none";
                document.body.appendChild(fileInput);

                // 2. 等待用户选择文件
                const file = await new Promise((resolve, reject) => {
                    fileInput.onchange = event => {
                        const file = event.target.files[0];
                        if (!file) reject(new Error("未选择文件"));
                        resolve(file);
                    };
                    fileInput.onerror = reject;
                    fileInput.click();
                });

                // 3. 读取文件内容
                const fileContent = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = event => resolve(event.target.result);
                    reader.onerror = reject;
                    reader.readAsText(file);
                });

                // 4. 解析JSON数据
                const importData = JSON.parse(fileContent);

                // 5. 验证数据格式
                if (!this.validateImportData(importData)) {
                    alert("导入文件格式不正确");
                    return;
                }

                // 6. 确认导入（警告会覆盖现有数据）
                if (
                    !confirm("警告：导入数据将覆盖现有的所有数据。是否继续？")
                ) {
                    return;
                }

                // 7. 执行导入
                await this.executeImport(importData);

                // 8. 清理
                document.body.removeChild(fileInput);

                alert("数据导入成功");
                console.log("数据导入完成");

                // 9. 重新加载页面以更新状态
                location.reload();
            } catch (error) {
                console.error("导入数据失败:", error);
                alert("导入数据失败: " + error.message);
            }
        },

        // 验证导入数据格式
        validateImportData(data) {
            // 基本结构验证
            if (!data || typeof data !== "object") return false;
            if (data.appInfo.name !== "PSY Password Manager") return false;
            return true;
        },

        // 执行实际导入操作
        async executeImport(data) {
            try {
                if (!this.db) {
                    await this.waitForDb();
                }

                // 1. 清空现有数据
                await this.clearObjectStore("psys");
                await this.clearObjectStore("settings");

                // 2. 导入站点数据
                for (const site of data.sites) {
                    await this.addPsy(site);
                }

                // 3. 导入设置数据
                for (const setting of data.settings) {
                    await this.saveSetting(setting.key, setting.value);
                }

                localStorage.NAMES = JSON.stringify(data.names);

                // 4. 更新内存中的设置状态
                const needRandomSaltSetting = data.settings.find(
                    s => s.key === "needRandomSalt"
                );
                this.names = data.names;
                if (needRandomSaltSetting) {
                    this.needRandomSalt = needRandomSaltSetting.value;
                }

                console.log("导入完成:", {
                    站点数量: data.sites.length,
                    设置数量: data.settings.length
                });
            } catch (error) {
                console.error("执行导入时出错:", error);
                throw error;
            }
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
                        "readonly"
                    );
                    const objectStore = transaction.objectStore("psys");
                    const request = objectStore.getAll();

                    request.onsuccess = event => {
                        resolve(event.target.result || []);
                    };

                    request.onerror = event => {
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
                        "readonly"
                    );
                    const objectStore = transaction.objectStore("settings");
                    const request = objectStore.getAll();

                    request.onsuccess = event => {
                        resolve(event.target.result || []);
                    };

                    request.onerror = event => {
                        reject(event.target.error);
                    };
                } catch (error) {
                    reject(error);
                }
            });
        },
        copy() {
            let text = document.querySelector("textarea");
            text.select();
            document.execCommand("cut");
        }
    }
});
