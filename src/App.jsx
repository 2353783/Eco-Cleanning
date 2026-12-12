import React, { useState, useEffect } from 'react';
import Navbar from './components/Navbar';
import LandingPage from './components/LandingPage';
import ClientDashboard from './components/ClientDashboard';
import AgentDashboard from './components/AgentDashboard';
import AdminDashboard from './components/AdminDashboard';
import AuthModal from './components/AuthModal';
import PWAInstallPrompt from './components/PWAInstallPrompt';

import {
  BOUQUETS,
  INITIAL_CLIENTS,
  INITIAL_AGENTS,
  INITIAL_PASSAGES,
  INITIAL_COMPLAINTS,
  INITIAL_ADMINS
} from './data/mockData';

import {
  mutateCloudSlice,
  subscribeToRealtimeSync,
  fetchServerData,
  getStoredData,
  setStoredData
} from './supabase';

const normalizePhone = (p) => {
  if (!p) return '';
  let str = String(p).replace(/[\s().-]/g, '');
  str = str.replace(/^(\+243|00243|\+242|00242)/, '');
  if (/^(243|242)\d{7,}$/.test(str)) {
    str = str.substring(3);
  }
  if (str.startsWith('0')) {
    str = str.substring(1);
  }
  return str;
};

const getScheduleForBouquet = (bouquetId) => {
  if (bouquetId === 'petit') return '1 passage / semaine (ex. Samedi matin)';
  if (bouquetId === 'grand') return 'Passages quotidiens 6j/7 (Lundi au Samedi — Contrat)';
  return '2 passages / semaine (ex. Mardi & Vendredi)';
};

export default function App() {
  const [currentRole, setCurrentRole] = useState(() => getStoredData('current_role', 'public'));
  const [currentUser, setCurrentUser] = useState(() => getStoredData('current_user', null));
  const [selectedBouquetId, setSelectedBouquetId] = useState(null);

  const [clients, setClients] = useState(() => getStoredData('clients', INITIAL_CLIENTS));
  const [agents, setAgents] = useState(() => getStoredData('agents', INITIAL_AGENTS));
  const [admins, setAdmins] = useState(() => getStoredData('admins', INITIAL_ADMINS));
  const [passages, setPassages] = useState(() => getStoredData('passages', INITIAL_PASSAGES));
  const [complaints, setComplaints] = useState(() => getStoredData('complaints', INITIAL_COMPLAINTS));

  // Active client & agent session IDs
  const [activeClientId, setActiveClientId] = useState(() => getStoredData('active_client_id', null));
  const [activeAgentId, setActiveAgentId] = useState(() => getStoredData('active_agent_id', null));

  // Auth modal state
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login');

  // PWA installation state & controller
  const [pwaTrigger, setPwaTrigger] = useState(null);

  // Real-time synchronization across Client, Agent, Admin profiles and browser tabs
  useEffect(() => {
    fetchServerData().then(db => {
      if (db) {
        if (Array.isArray(db.clients)) setClients(db.clients);
        if (Array.isArray(db.agents)) setAgents(db.agents);
        if (Array.isArray(db.admins)) setAdmins(db.admins);
        if (Array.isArray(db.passages)) setPassages(db.passages);
        if (Array.isArray(db.complaints)) setComplaints(db.complaints);
      }
    });

    const unsubscribe = subscribeToRealtimeSync(({ sliceKey, data }) => {
      if (!data) return;
      if (sliceKey === 'clients') setClients(data);
      if (sliceKey === 'agents') setAgents(data);
      if (sliceKey === 'admins') setAdmins(data);
      if (sliceKey === 'passages') setPassages(data);
      if (sliceKey === 'complaints') setComplaints(data);
    });
    return () => unsubscribe();
  }, []);

  // Keep currentUser synced with fresh cloud updates for active Client / Agent / Admin
  useEffect(() => {
    if (currentRole === 'client' && activeClientId) {
      const fresh = clients.find(c => c.id === activeClientId);
      if (fresh) {
        setCurrentUser(fresh);
        setStoredData('current_user', fresh);
      }
    } else if (currentRole === 'agent' && activeAgentId) {
      const fresh = agents.find(a => a.id === activeAgentId);
      if (fresh) {
        setCurrentUser(fresh);
        setStoredData('current_user', fresh);
      }
    } else if (currentRole === 'admin' && currentUser?.id) {
      const fresh = admins.find(a => a.id === currentUser.id);
      if (fresh) {
        setCurrentUser(fresh);
        setStoredData('current_user', fresh);
      }
    }
  }, [clients, agents, admins, activeClientId, activeAgentId, currentRole, currentUser?.id]);

  const activeClient = clients.find(c => c.id === activeClientId) || currentUser || clients[0];
  const activeAgent = agents.find(a => a.id === activeAgentId) || currentUser || agents[0];

  useEffect(() => {
    if (currentRole) {
      setStoredData('current_role', currentRole);
    }
  }, [currentRole]);

  const handleSetRole = (role) => {
    setCurrentRole(role);
    setStoredData('current_role', role);
  };

  const handleOpenAuth = (mode = 'login', bouquetId = null) => {
    setAuthModalMode(mode);
    setSelectedBouquetId(bouquetId);
    setIsAuthOpen(true);
  };

  const handleLogout = () => {
    handleSetRole('public');
    setCurrentUser(null);
    setStoredData('current_user', null);
    setActiveClientId(null);
    setStoredData('active_client_id', null);
    setActiveAgentId(null);
    setStoredData('active_agent_id', null);
    setSelectedBouquetId(null);
  };

  const handleLoginSuccess = async (role, formData, onError) => {
    const cleanPhone = normalizePhone(formData.phone);
    const rawPhone = formData.phone ? formData.phone.trim() : '';

    const matchPhone = (stored) =>
      Boolean((cleanPhone && normalizePhone(stored) === cleanPhone) || (rawPhone && stored?.trim() === rawPhone));

    // ─── INSCRIPTION client ───────────────────────────────────────────
    if (role === 'register') {
      const preselectedBouquet = BOUQUETS.find(b => b.id === selectedBouquetId) || null;
      const newClient = {
        id: `cli-${Date.now()}`,
        name: formData.name.trim(),
        phone: rawPhone,
        password: formData.password,
        ville: formData.ville || 'Kinshasa',
        commune: formData.commune || '',
        quartier: formData.quartier || '',
        avenue: formData.avenue || 'Avenue Principale',
        parcelleNo: formData.parcelleNo || 'N° 1',
        bouquetId: preselectedBouquet ? preselectedBouquet.id : 'moyen',
        bouquetName: preselectedBouquet ? preselectedBouquet.name : 'Moyen Bouquet',
        bouquetPassages: preselectedBouquet ? preselectedBouquet.passages : '2 passages par semaine',
        bouquetValidated: false,
        bouquetValidatedAt: null,
        status: 'En attente de validation du bouquet',
        subscriptionStartDate: null,
        subscriptionExpires: null,
        paymentHistory: []
      };

      let duplicateDetected = false;
      const { data: updatedClients, saveResult } = await mutateCloudSlice('clients', clients, (latestClients) => {
        if (latestClients.some(c => matchPhone(c.phone))) {
          duplicateDetected = true;
          return latestClients;
        }
        return [newClient, ...latestClients.filter(c => c.id !== newClient.id)];
      });

      setClients(updatedClients);

      if (duplicateDetected) {
        onError('Un compte client existe déjà avec ce numéro de téléphone. Veuillez vous connecter.');
        return;
      }

      if (saveResult?.supabaseError && !saveResult?.supabaseSynced) {
        console.warn('[Register] Sauvegarde cloud en attente:', saveResult.supabaseError);
      }

      setActiveClientId(newClient.id);
      setStoredData('active_client_id', newClient.id);
      setCurrentUser(newClient);
      setStoredData('current_user', newClient);
      setCurrentRole('client');
      setStoredData('current_role', 'client');
      setIsAuthOpen(false);
      return;
    }

    // ─── CONNEXION automatique : charger les comptes frais puis chercher Client → Agent → Admin ─
    const pwd = formData.password;
    let currentClients = clients;
    let currentAgents = agents;
    let currentAdmins = admins;

    const freshDb = await fetchServerData();
    if (freshDb) {
      if (Array.isArray(freshDb.clients)) {
        currentClients = freshDb.clients;
        setClients(freshDb.clients);
      }
      if (Array.isArray(freshDb.agents)) {
        currentAgents = freshDb.agents;
        setAgents(freshDb.agents);
      }
      if (Array.isArray(freshDb.admins)) {
        currentAdmins = freshDb.admins;
        setAdmins(freshDb.admins);
      }
    }

    // 1. Client ?
    const foundClient = currentClients.find(c => matchPhone(c.phone) && c.password === pwd);
    if (foundClient) {
      setActiveClientId(foundClient.id);
      setStoredData('active_client_id', foundClient.id);
      setCurrentUser(foundClient);
      setStoredData('current_user', foundClient);
      setCurrentRole('client');
      setStoredData('current_role', 'client');
      setIsAuthOpen(false);
      return;
    }

    // 2. Agent ?
    const foundAgent = currentAgents.find(a => matchPhone(a.phone) && a.password === pwd);
    if (foundAgent) {
      setActiveAgentId(foundAgent.id);
      setStoredData('active_agent_id', foundAgent.id);
      setCurrentUser(foundAgent);
      setStoredData('current_user', foundAgent);
      setCurrentRole('agent');
      setStoredData('current_role', 'agent');
      setIsAuthOpen(false);
      return;
    }

    // 3. Admin ?
    const foundAdmin = currentAdmins.find(a => matchPhone(a.phone) && a.password === pwd);
    if (foundAdmin) {
      setCurrentUser(foundAdmin);
      setStoredData('current_user', foundAdmin);
      setCurrentRole('admin');
      setStoredData('current_role', 'admin');
      setIsAuthOpen(false);
      return;
    }

    // Aucun compte trouvé
    onError('Numéro de téléphone ou mot de passe incorrect. Vérifiez vos informations.');
  };

  const handleAddAgent = async (newAgent) => {
    const cleanPhone = normalizePhone(newAgent.phone);
    let duplicate = false;
    const { data: updatedAgents, saveResult } = await mutateCloudSlice('agents', agents, (latestAgents) => {
      if (latestAgents.some(a => cleanPhone && normalizePhone(a.phone) === cleanPhone)) {
        duplicate = true;
        return latestAgents;
      }
      return [newAgent, ...latestAgents.filter(a => a.id !== newAgent.id)];
    });
    setAgents(updatedAgents);
    return { duplicate, saveResult };
  };

  const handleDeleteAgent = async (agentId) => {
    const { data: updatedAgents } = await mutateCloudSlice('agents', agents, (latestAgents) =>
      latestAgents.filter(a => a.id !== agentId)
    );
    setAgents(updatedAgents);
  };

  const handleAddAdmin = async (newAdmin) => {
    const cleanPhone = normalizePhone(newAdmin.phone);
    let duplicate = false;
    const { data: updatedAdmins, saveResult } = await mutateCloudSlice('admins', admins, (latestAdmins) => {
      if (latestAdmins.some(a => cleanPhone && normalizePhone(a.phone) === cleanPhone)) {
        duplicate = true;
        return latestAdmins;
      }
      return [newAdmin, ...latestAdmins.filter(a => a.id !== newAdmin.id)];
    });
    setAdmins(updatedAdmins);
    return { duplicate, saveResult };
  };

  const handleDeleteAdmin = async (adminId) => {
    let blockedLast = false;
    const { data: updatedAdmins } = await mutateCloudSlice('admins', admins, (latestAdmins) => {
      if (latestAdmins.length <= 1) {
        blockedLast = true;
        return latestAdmins;
      }
      return latestAdmins.filter(a => a.id !== adminId);
    });
    if (blockedLast) {
      alert("Impossible de supprimer le dernier administrateur principal.");
      return;
    }
    setAdmins(updatedAdmins);
  };

  const handleDeleteClient = async (clientId) => {
    const { data: updatedClients } = await mutateCloudSlice('clients', clients, (latestClients) =>
      latestClients.filter(c => c.id !== clientId)
    );
    setClients(updatedClients);
  };

  // Client profile update
  const handleUpdateClient = async (updatedData) => {
    const targetId = activeClientId || currentUser?.id;
    const { data: updatedClients } = await mutateCloudSlice('clients', clients, (latestClients) =>
      latestClients.map(c => c.id === targetId ? { ...c, ...updatedData } : c)
    );
    setClients(updatedClients);

    const updatedUser = { ...(currentUser || {}), ...updatedData };
    setCurrentUser(updatedUser);
    setStoredData('current_user', updatedUser);
  };

  // Client validates their chosen bouquet BEFORE payment and Admin validation
  const handleValidateBouquet = async (bouquetId) => {
    const b = BOUQUETS.find(item => item.id === bouquetId);
    if (!b) return null;

    const targetId = activeClientId || currentUser?.id;
    const validatedAt = new Date().toISOString();
    let updatedClientRecord = null;

    const { data: updatedClients, saveResult } = await mutateCloudSlice('clients', clients, (latestClients) =>
      latestClients.map(c => {
        if (c.id === targetId) {
          const nextStatus = c.status === 'Actif' || c.status === 'En attente de validation Admin'
            ? c.status
            : 'Bouquet validé — En attente de paiement';
          updatedClientRecord = {
            ...c,
            bouquetId: b.id,
            bouquetName: b.name,
            bouquetPassages: b.passages,
            bouquetValidated: true,
            bouquetValidatedAt: validatedAt,
            status: nextStatus
          };
          return updatedClientRecord;
        }
        return c;
      })
    );

    setClients(updatedClients);
    if (updatedClientRecord) {
      setCurrentUser(updatedClientRecord);
      setStoredData('current_user', updatedClientRecord);
    }

    return { bouquet: b, saveResult };
  };

  const handleAddPayment = async (paymentObj) => {
    const todayStr = new Date().toISOString().split('T')[0];
    const b = BOUQUETS.find(item => item.id === paymentObj.bouquetId);
    const newPayment = {
      id: `pay-${Date.now()}`,
      date: todayStr,
      startDate: null,
      endDate: null,
      bouquetPassages: b?.passages || paymentObj.bouquetPassages || '',
      ...paymentObj,
      status: 'En attente'
    };

    const targetId = activeClientId || currentUser?.id;
    const { data: updatedClients } = await mutateCloudSlice('clients', clients, (latestClients) =>
      latestClients.map(c => {
        if (c.id === targetId) {
          return {
            ...c,
            status: 'En attente de validation Admin',
            bouquetId: paymentObj.bouquetId,
            bouquetName: paymentObj.bouquetName,
            bouquetPassages: b?.passages || c.bouquetPassages || '',
            bouquetValidated: true,
            bouquetValidatedAt: c.bouquetValidatedAt || new Date().toISOString(),
            paymentHistory: [newPayment, ...(c.paymentHistory || [])]
          };
        }
        return c;
      })
    );

    setClients(updatedClients);
  };

  const handleValidatePayment = async (clientId, paymentId) => {
    const today = new Date();
    const startDateStr = today.toISOString().split('T')[0];

    const endDateObj = new Date(today);
    endDateObj.setDate(endDateObj.getDate() + 30);
    const endDateStr = endDateObj.toISOString().split('T')[0];

    let targetClient = null;

    const { data: updatedClients } = await mutateCloudSlice('clients', clients, (latestClients) =>
      latestClients.map(c => {
        if (c.id === clientId) {
          let approvedPayment = null;
          const updatedHistory = (c.paymentHistory || []).map(p => {
            if (p.id === paymentId) {
              approvedPayment = p;
              return {
                ...p,
                status: 'Validé',
                startDate: startDateStr,
                endDate: endDateStr
              };
            }
            return p;
          });

          const b = BOUQUETS.find(item => item.id === (approvedPayment?.bouquetId || c.bouquetId));
          const nextClient = {
            ...c,
            bouquetId: b?.id || c.bouquetId,
            bouquetName: b?.name || c.bouquetName,
            bouquetPassages: b?.passages || c.bouquetPassages,
            bouquetValidated: true,
            status: 'Actif',
            subscriptionStartDate: startDateStr,
            subscriptionExpires: endDateStr,
            paymentHistory: updatedHistory
          };
          targetClient = nextClient;
          return nextClient;
        }
        return c;
      })
    );

    setClients(updatedClients);

    // Auto-create upcoming passage for this client if none active
    if (targetClient) {
      const bouquetInfo = BOUQUETS.find(b => b.id === targetClient.bouquetId);
      const { data: updatedPassages } = await mutateCloudSlice('passages', passages, (latestPassages) => {
        const hasUpcoming = latestPassages.some(p => p.clientId === clientId && p.status === 'Planifié');
        if (hasUpcoming) return latestPassages;

        const assignedAgent =
          agents.find(a => a.id === targetClient.assignedAgentId) ||
          agents.find(a =>
            a.quartiersAssigned && (
              a.quartiersAssigned.includes(targetClient.commune) ||
              a.quartiersAssigned.includes(targetClient.quartier) ||
              a.quartiersAssigned.includes(targetClient.ville)
            )
          ) ||
          agents[0];

        const newPassage = {
          id: `pas-${Date.now()}`,
          clientId: targetClient.id,
          clientName: targetClient.name,
          ville: targetClient.ville || 'Kinshasa',
          commune: targetClient.commune || 'Commune',
          quartier: targetClient.quartier || 'Quartier',
          avenue: targetClient.avenue || 'Avenue',
          parcelleNo: targetClient.parcelleNo || 'N° 1',
          bouquetId: targetClient.bouquetId || 'moyen',
          bouquetName: targetClient.bouquetName || bouquetInfo?.name || 'Moyen Bouquet',
          bouquetPassages: targetClient.bouquetPassages || bouquetInfo?.passages || '2 passages par semaine',
          schedulePattern: getScheduleForBouquet(targetClient.bouquetId),
          agentId: assignedAgent ? assignedAgent.id : 'agt-1',
          agentName: assignedAgent ? assignedAgent.name : 'KAPUKU Alain',
          tricycleNo: assignedAgent ? assignedAgent.tricycleNo : 'Tricycle EcoClean #01',
          date: startDateStr,
          timeSlot: '08:00 - 11:30',
          status: 'Planifié',
          completedAt: null,
          agentNote: null,
          clientRating: null,
          clientFeedback: null
        };
        return [newPassage, ...latestPassages];
      });
      setPassages(updatedPassages);
    }
  };

  // Admin dispatches an Agent to a Client according to their validated bouquet
  const handleDispatchAgent = async ({ clientId, agentId, date, timeSlot }) => {
    const targetClient = clients.find(c => c.id === clientId);
    const assignedAgent = agents.find(a => a.id === agentId) || agents[0];
    if (!targetClient || !assignedAgent) return null;

    const bouquetInfo = BOUQUETS.find(b => b.id === targetClient.bouquetId);
    const bouquetId = targetClient.bouquetId || bouquetInfo?.id || 'moyen';
    const bouquetName = targetClient.bouquetName || bouquetInfo?.name || 'Moyen Bouquet';
    const bouquetPassages = targetClient.bouquetPassages || bouquetInfo?.passages || '2 passages par semaine';
    const schedulePattern = getScheduleForBouquet(bouquetId);
    const scheduledDate = date || new Date().toISOString().split('T')[0];
    const slot = timeSlot || '08:00 - 11:30';

    // 1. Enregistrer l'agent affecté sur la fiche client
    const { data: updatedClients } = await mutateCloudSlice('clients', clients, (latestClients) =>
      latestClients.map(c =>
        c.id === clientId
          ? {
              ...c,
              assignedAgentId: assignedAgent.id,
              assignedAgentName: assignedAgent.name,
              assignedTricycleNo: assignedAgent.tricycleNo,
              assignedAt: new Date().toISOString()
            }
          : c
      )
    );
    setClients(updatedClients);

    // 2. Créer ou mettre à jour la mission Planifié dans passages avec les détails du bouquet
    const { data: updatedPassages, saveResult } = await mutateCloudSlice('passages', passages, (latestPassages) => {
      const existingPlanIdx = latestPassages.findIndex(
        p => p.clientId === clientId && p.status === 'Planifié'
      );

      if (existingPlanIdx !== -1) {
        return latestPassages.map((p, idx) =>
          idx === existingPlanIdx
            ? {
                ...p,
                agentId: assignedAgent.id,
                agentName: assignedAgent.name,
                tricycleNo: assignedAgent.tricycleNo,
                bouquetId,
                bouquetName,
                bouquetPassages,
                schedulePattern,
                date: scheduledDate,
                timeSlot: slot
              }
            : p
        );
      }

      const newPassage = {
        id: `pas-${Date.now()}`,
        clientId: targetClient.id,
        clientName: targetClient.name,
        ville: targetClient.ville || 'Kinshasa',
        commune: targetClient.commune || 'Commune',
        quartier: targetClient.quartier || 'Quartier',
        avenue: targetClient.avenue || 'Avenue',
        parcelleNo: targetClient.parcelleNo || 'N° 1',
        bouquetId,
        bouquetName,
        bouquetPassages,
        schedulePattern,
        agentId: assignedAgent.id,
        agentName: assignedAgent.name,
        tricycleNo: assignedAgent.tricycleNo,
        date: scheduledDate,
        timeSlot: slot,
        status: 'Planifié',
        completedAt: null,
        agentNote: null,
        clientRating: null,
        clientFeedback: null
      };
      return [newPassage, ...latestPassages];
    });
    setPassages(updatedPassages);

    return { saveResult, assignedAgent, bouquetName, bouquetPassages };
  };

  const handleConfirmPassage = async (passageId, agentNote) => {
    const { data: updatedPassages } = await mutateCloudSlice('passages', passages, (latestPassages) =>
      latestPassages.map(p => {
        if (p.id === passageId) {
          return {
            ...p,
            status: 'Ramassé',
            completedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            agentNote
          };
        }
        return p;
      })
    );

    setPassages(updatedPassages);
  };

  const handleRateAgent = async (passageId, rating, feedback) => {
    let affectedAgentId = null;
    const { data: updatedPassages } = await mutateCloudSlice('passages', passages, (latestPassages) =>
      latestPassages.map(p => {
        if (p.id === passageId) {
          affectedAgentId = p.agentId;
          return {
            ...p,
            clientRating: rating,
            clientFeedback: feedback
          };
        }
        return p;
      })
    );

    setPassages(updatedPassages);

    if (affectedAgentId) {
      const { data: updatedAgents } = await mutateCloudSlice('agents', agents, (latestAgents) =>
        latestAgents.map(a => {
          if (a.id === affectedAgentId) {
            const currentCount = a.ratingsCount || 0;
            const currentAvg = a.ratingAvg || 5.0;
            const newCount = currentCount + 1;
            const newAvg = Number(((currentAvg * currentCount + rating) / newCount).toFixed(1));
            return { ...a, ratingAvg: newAvg, ratingsCount: newCount };
          }
          return a;
        })
      );
      setAgents(updatedAgents);
    }
  };

  const handleSubmitComplaint = async (complaintData) => {
    const curClient = activeClient || currentUser;
    const newComplaint = {
      id: `rec-${Date.now()}`,
      clientId: curClient?.id || 'cli-1',
      clientName: curClient?.name || 'Client Eco Clean',
      phone: curClient?.phone || '',
      quartier: curClient?.quartier || '',
      avenue: curClient ? `${curClient.avenue} ${curClient.parcelleNo}` : '',
      agentAssigned: curClient?.assignedAgentName || 'KAPUKU Alain',
      date: new Date().toISOString().split('T')[0],
      ...complaintData,
      status: 'En cours de traitement'
    };

    const { data: updatedComplaints } = await mutateCloudSlice('complaints', complaints, (latestComplaints) =>
      [newComplaint, ...latestComplaints]
    );
    setComplaints(updatedComplaints);
  };

  const handleResolveComplaint = async (complaintId) => {
    const { data: updatedComplaints } = await mutateCloudSlice('complaints', complaints, (latestComplaints) =>
      latestComplaints.map(c => c.id === complaintId ? { ...c, status: 'Résolu' } : c)
    );
    setComplaints(updatedComplaints);
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF' }}>

      {/* Top Navbar Header */}
      <Navbar
        currentUser={currentUser}
        currentRole={currentRole}
        onLogout={handleLogout}
        onOpenAuth={handleOpenAuth}
        canInstall={pwaTrigger?.canInstall}
        onInstall={pwaTrigger?.triggerInstall}
      />

      {/* Main View Router with Animated Page Transition */}
      <main key={currentRole} className="page-transition-enter" style={{ flex: 1 }}>
        {currentRole === 'public' && (
          <LandingPage
            onSelectRole={handleSetRole}
            onOpenAuth={handleOpenAuth}
            passages={passages}
            canInstall={pwaTrigger?.canInstall}
            onInstall={pwaTrigger?.triggerInstall}
          />
        )}

        {currentRole === 'client' && (
          <ClientDashboard
            client={activeClient}
            onUpdateClient={handleUpdateClient}
            onValidateBouquet={handleValidateBouquet}
            passages={passages}
            onAddPayment={handleAddPayment}
            onRateAgent={handleRateAgent}
            onSubmitComplaint={handleSubmitComplaint}
          />
        )}

        {currentRole === 'agent' && (
          <AgentDashboard
            agent={activeAgent}
            passages={passages}
            onConfirmPassage={handleConfirmPassage}
          />
        )}

        {currentRole === 'admin' && (
          <AdminDashboard
            clients={clients}
            agents={agents}
            admins={admins}
            passages={passages}
            complaints={complaints}
            onValidatePayment={handleValidatePayment}
            onDispatchAgent={handleDispatchAgent}
            onResolveComplaint={handleResolveComplaint}
            onAddAgent={handleAddAgent}
            onAddAdmin={handleAddAdmin}
            onDeleteClient={handleDeleteClient}
            onDeleteAgent={handleDeleteAgent}
            onDeleteAdmin={handleDeleteAdmin}
          />
        )}
      </main>

      {/* Modal Authentication */}
      <AuthModal
        isOpen={isAuthOpen}
        mode={authModalMode}
        selectedBouquetId={selectedBouquetId}
        onClose={() => setIsAuthOpen(false)}
        onLoginSuccess={handleLoginSuccess}
      />

      {/* PWA Installation Prompt (Android, iOS, Windows, Mac, Linux) */}
      <PWAInstallPrompt onTriggerReady={setPwaTrigger} />

    </div>
  );
}
