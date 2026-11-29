import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useOrganization } from '../../hooks/useOrganization';
import { useAuth } from '../../hooks/useAuth';
import { Building2, Globe, Users, ArrowRight, AlertCircle, LogOut } from 'lucide-react';

export const OrganizationSetup: React.FC = () => {
  const { memberships, createOrganization } = useOrganization();
  const { signOut } = useAuth();
  const navigate = useNavigate();

  // If user already belongs to an organization, redirect directly to dashboard
  useEffect(() => {
    if (memberships.length > 0) {
      navigate('/app', { replace: true });
    }
  }, [memberships, navigate]);

  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('Manufacturing & Hardware');
  const [companySize, setCompanySize] = useState('51-200');
  const [country, setCountry] = useState('India');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please provide your organization name.');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      await createOrganization({
        name: name.trim(),
        industry,
        company_size: companySize,
        country,
      });
      navigate('/app', { replace: true });
    } catch (err: any) {
      setError(err?.message || 'Failed to initialize organization workspace.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex items-center justify-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-primary text-on-primary flex items-center justify-center font-bold text-lg shadow-sm">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xl font-bold tracking-tight text-on-surface">Workspace Setup</span>
            <span className="text-xs font-semibold text-secondary ml-1.5 px-2 py-0.5 rounded-full bg-surface-container-high">
              Multi-Tenant
            </span>
          </div>
        </div>
        <h2 className="mt-6 text-center text-2xl font-bold tracking-tight text-on-surface">
          Create your procurement organization
        </h2>
        <p className="mt-2 text-center text-sm text-secondary">
          You will become the organization owner with full administrative authority.
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-surface-container-lowest py-8 px-4 shadow-sm sm:rounded-2xl sm:px-10 border border-outline-variant/30">
          {error && (
            <div className="mb-5 p-3.5 rounded-xl bg-error-container/30 border border-error-container text-on-error-container text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" />
              <span className="leading-relaxed">{error}</span>
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit}>
            <div>
              <label htmlFor="name" className="block text-xs font-semibold text-on-surface mb-1">
                Organization / Company Name
              </label>
              <div className="relative rounded-lg shadow-xs">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                  <Building2 className="h-4 w-4 text-outline" />
                </div>
                <input
                  id="name"
                  name="name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Acme Global Corporation"
                  className="block w-full rounded-lg bg-surface-container-low pl-9 pr-3 py-2 text-sm text-on-surface placeholder:text-outline border border-outline-variant/40 focus:outline-none focus:ring-2 focus:ring-primary-container"
                />
              </div>
            </div>

            <div>
              <label htmlFor="industry" className="block text-xs font-semibold text-on-surface mb-1">
                Primary Industry
              </label>
              <select
                id="industry"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                className="block w-full rounded-lg bg-surface-container-low px-3 py-2 text-sm text-on-surface border border-outline-variant/40 focus:outline-none focus:ring-2 focus:ring-primary-container"
              >
                <option value="Manufacturing & Hardware">Manufacturing & Hardware</option>
                <option value="Electronics & Semiconductors">Electronics & Semiconductors</option>
                <option value="Automotive & Aerospace">Automotive & Aerospace</option>
                <option value="Industrial Machinery">Industrial Machinery</option>
                <option value="Consumer Goods & Retail">Consumer Goods & Retail</option>
                <option value="Software & IT Services">Software & IT Services</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="size" className="block text-xs font-semibold text-on-surface mb-1">
                  Company Size
                </label>
                <select
                  id="size"
                  value={companySize}
                  onChange={(e) => setCompanySize(e.target.value)}
                  className="block w-full rounded-lg bg-surface-container-low px-3 py-2 text-sm text-on-surface border border-outline-variant/40 focus:outline-none focus:ring-2 focus:ring-primary-container"
                >
                  <option value="1-10">1-10 employees</option>
                  <option value="11-50">11-50 employees</option>
                  <option value="51-200">51-200 employees</option>
                  <option value="201-1000">201-1000 employees</option>
                  <option value="1000+">1000+ employees</option>
                </select>
              </div>

              <div>
                <label htmlFor="country" className="block text-xs font-semibold text-on-surface mb-1">
                  Country
                </label>
                <input
                  id="country"
                  type="text"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="block w-full rounded-lg bg-surface-container-low px-3 py-2 text-sm text-on-surface border border-outline-variant/40 focus:outline-none focus:ring-2 focus:ring-primary-container"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex justify-center items-center gap-2 py-2.5 px-4 border border-transparent rounded-lg text-sm font-semibold text-on-primary bg-primary hover:bg-primary-container transition-colors shadow-sm disabled:opacity-50 cursor-pointer mt-2"
            >
              {loading ? (
                <div className="w-4 h-4 border-2 border-on-primary/30 border-t-on-primary rounded-full animate-spin" />
              ) : (
                <>
                  <span>Create Workspace</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 text-center border-t border-outline-variant/30 pt-4">
            <button
              onClick={() => signOut()}
              className="inline-flex items-center gap-1.5 text-xs text-secondary hover:text-error transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
